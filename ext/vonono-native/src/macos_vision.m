#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
#import <Foundation/Foundation.h>
#import <ImageIO/ImageIO.h>
#import <QuartzCore/QuartzCore.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#include <dlfcn.h>
#include <fcntl.h>
#include <mach/mach.h>
#include <mach/vm_map.h>
#include <malloc/malloc.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>

bool vonono_copy_file_to_clipboard(const char *utf8_path) {
    if (!utf8_path || !utf8_path[0]) return false;
    @autoreleasepool {
        NSString *nsPath = [NSString stringWithUTF8String:utf8_path];
        if (!nsPath || ![[NSFileManager defaultManager] fileExistsAtPath:nsPath]) return false;
        NSURL *fileURL = [NSURL fileURLWithPath:nsPath];
        NSPasteboard *pb = [NSPasteboard generalPasteboard];
        if (!fileURL || !pb) return false;
        [pb clearContents];
        NSPasteboardItem *item = [[NSPasteboardItem alloc] init];
        [item setString:fileURL.absoluteString forType:NSPasteboardTypeFileURL];
        NSString *ext = nsPath.pathExtension.lowercaseString;
        NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfItemAtPath:nsPath error:nil];
        unsigned long long fileSize = [attrs fileSize];
        // Avoid pinning giant (>4 MB) GIF blobs inside AppKit's NSPasteboard NSConcreteData cache;
        // FileURL already pastes cleanly into Finder, WeChat, Slack, Discord, and Notion with 0 RAM.
        BOOL embedRaw = ([ext isEqualToString:@"png"] && fileSize > 0 && fileSize <= 24ULL * 1024 * 1024)
            || ([ext isEqualToString:@"gif"] && fileSize > 0 && fileSize <= 4ULL * 1024 * 1024);
        NSData *data = embedRaw ? [NSData dataWithContentsOfFile:nsPath options:NSDataReadingMappedIfSafe error:nil] : nil;
        if (data.length > 0) [item setData:data forType:[ext isEqualToString:@"gif"] ? @"com.compuserve.gif" : NSPasteboardTypePNG];
        return [pb writeObjects:@[ item ]] ? true : false;
    }
}

bool vonono_copy_image_file_to_clipboard(const char *utf8_path) {
    if (!utf8_path || !utf8_path[0]) return false;
    @autoreleasepool {
        NSString *nsPath = [NSString stringWithUTF8String:utf8_path];
        if (!nsPath || ![[NSFileManager defaultManager] fileExistsAtPath:nsPath]) return false;
        // Read owned PNG bytes (no FileURL) so ephemeral /tmp files can be deleted right after copy
        NSData *data = [NSData dataWithContentsOfFile:nsPath];
        NSPasteboard *pb = [NSPasteboard generalPasteboard];
        if (!data || data.length == 0 || !pb) return false;
        [pb clearContents];
        NSPasteboardItem *item = [[NSPasteboardItem alloc] init];
        [item setData:data forType:NSPasteboardTypePNG];
        return [pb writeObjects:@[ item ]] ? true : false;
    }
}

bool vonono_copy_png_bytes_to_clipboard(const uint8_t *bytes, size_t len) {
    if (!bytes || len == 0) return false;
    @autoreleasepool {
        NSData *data = [NSData dataWithBytes:bytes length:len];
        NSPasteboard *pb = [NSPasteboard generalPasteboard];
        if (!data || data.length == 0 || !pb) return false;
        [pb clearContents];
        NSPasteboardItem *item = [[NSPasteboardItem alloc] init];
        [item setData:data forType:NSPasteboardTypePNG];
        return [pb writeObjects:@[ item ]] ? true : false;
    }
}

void vonono_free_cstring(char *ptr) { if (ptr) free(ptr); }

static void vonono_fill_display_metrics(CGDirectDisplayID display_id, double *out_x, double *out_y, double *out_w, double *out_h, double *out_scale) {
    CGRect bounds = CGDisplayBounds(display_id);
    if (out_x) *out_x = bounds.origin.x;
    if (out_y) *out_y = bounds.origin.y;
    if (out_w) *out_w = bounds.size.width;
    if (out_h) *out_h = bounds.size.height;
    double scale = 1.0;
    CGDisplayModeRef mode = CGDisplayCopyDisplayMode(display_id);
    if (mode) {
        size_t pw = CGDisplayModeGetPixelWidth(mode);
        if (bounds.size.width > 0.0 && pw > 0) {
            scale = (double)pw / bounds.size.width;
        }
        CGDisplayModeRelease(mode);
    }
    if (scale < 0.5) scale = 1.0;
    if (out_scale) *out_scale = scale;
}

bool vonono_display_for_point(double px, double py, uint32_t *out_display_id, double *out_x, double *out_y, double *out_w, double *out_h, double *out_scale) {
    CGDirectDisplayID display_id = CGMainDisplayID();
    uint32_t count = 0;
    CGPoint pt = CGPointMake(px, py);
    if (CGGetDisplaysWithPoint(pt, 1, &display_id, &count) != kCGErrorSuccess || count == 0) {
        display_id = CGMainDisplayID();
    }
    if (out_display_id) *out_display_id = (uint32_t)display_id;
    vonono_fill_display_metrics(display_id, out_x, out_y, out_w, out_h, out_scale);
    return true;
}

bool vonono_active_display_info(uint32_t *out_display_id, double *out_x, double *out_y, double *out_w, double *out_h, double *out_scale) {
    CGDirectDisplayID display_id = CGMainDisplayID();
    CGEventRef ev = CGEventCreate(NULL);
    if (ev) {
        CGPoint pt = CGEventGetLocation(ev);
        CFRelease(ev);
        uint32_t count = 0;
        if (CGGetDisplaysWithPoint(pt, 1, &display_id, &count) != kCGErrorSuccess || count == 0) {
            display_id = CGMainDisplayID();
        }
    }
    if (out_display_id) *out_display_id = (uint32_t)display_id;
    vonono_fill_display_metrics(display_id, out_x, out_y, out_w, out_h, out_scale);
    return true;
}

typedef CGImageRef (*cg_display_create_image_fn)(CGDirectDisplayID);
typedef CGImageRef (*cg_display_create_image_rect_fn)(CGDirectDisplayID, CGRect);

static CGImageRef vonono_capture_via_sck(uint32_t display_id, bool has_rect, double rx, double ry, double rw, double rh) {
    if (@available(macOS 14.0, *)) {
        if (!CGPreflightScreenCaptureAccess()) return NULL;
        __block CGImageRef captured = NULL;
        dispatch_semaphore_t sem = dispatch_semaphore_create(0);
        [SCShareableContent getShareableContentExcludingDesktopWindows:NO
                                                   onScreenWindowsOnly:YES
                                                     completionHandler:^(SCShareableContent *content, NSError *err) {
            if (err || !content) {
                dispatch_semaphore_signal(sem);
                return;
            }
            SCDisplay *target = nil;
            for (SCDisplay *d in content.displays) {
                if (d.displayID == (CGDirectDisplayID)display_id) {
                    target = d;
                    break;
                }
            }
            if (!target && content.displays.count > 0) target = content.displays.firstObject;
            if (!target) {
                dispatch_semaphore_signal(sem);
                return;
            }
            double dx = 0, dy = 0, dw = target.width, dh = target.height, scale = 1.0;
            vonono_fill_display_metrics(target.displayID, &dx, &dy, &dw, &dh, &scale);

            SCContentFilter *filter = [[SCContentFilter alloc] initWithDisplay:target excludingWindows:@[]];
            SCStreamConfiguration *cfg = [[SCStreamConfiguration alloc] init];
            cfg.showsCursor = NO;
            if (has_rect && rw > 0.0 && rh > 0.0) {
                // Convert global screen rect into display-local points for sourceRect
                double lx = rx - dx;
                double ly = ry - dy;
                cfg.sourceRect = CGRectMake(lx, ly, rw, rh);
                cfg.width = (size_t)llround(fmax(1.0, rw * scale));
                cfg.height = (size_t)llround(fmax(1.0, rh * scale));
            } else {
                cfg.width = (size_t)llround(fmax(1.0, dw * scale));
                cfg.height = (size_t)llround(fmax(1.0, dh * scale));
            }
            [SCScreenshotManager captureImageWithFilter:filter
                                          configuration:cfg
                                      completionHandler:^(CGImageRef img, NSError *capErr) {
                if (!capErr && img) {
                    captured = CGImageRetain(img);
                }
                dispatch_semaphore_signal(sem);
            }];
        }];
        dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(1.8 * NSEC_PER_SEC)));
        return captured;
    }
    return NULL;
}

CGImageRef vonono_capture_display_cgimage(uint32_t display_id, bool has_rect, double rx, double ry, double rw, double rh) {
    @autoreleasepool {
        CGImageRef sck = vonono_capture_via_sck(display_id, has_rect, rx, ry, rw, rh);
        if (sck) return sck;
        // Fallback to CoreGraphics dynamic lookup for older macOS (< 14.0) or SCK unavailability
        if (has_rect && rw > 0.0 && rh > 0.0) {
            cg_display_create_image_rect_fn fn = (cg_display_create_image_rect_fn)dlsym(RTLD_DEFAULT, "CGDisplayCreateImageForRect");
            if (fn) {
                double dx = 0, dy = 0, dw = 0, dh = 0, scale = 1.0;
                vonono_fill_display_metrics((CGDirectDisplayID)display_id, &dx, &dy, &dw, &dh, &scale);
                return fn((CGDirectDisplayID)display_id, CGRectMake(rx - dx, ry - dy, rw, rh));
            }
        } else {
            cg_display_create_image_fn fn = (cg_display_create_image_fn)dlsym(RTLD_DEFAULT, "CGDisplayCreateImage");
            if (fn) return fn((CGDirectDisplayID)display_id);
        }
        return NULL;
    }
}

void vonono_release_malloc_memory(void) {
    @autoreleasepool {
        if ([NSThread isMainThread]) {
            [CATransaction flush];
        }
        [[NSURLCache sharedURLCache] removeAllCachedResponses];
        int purgeState = 0;
        vm_purgable_control(mach_task_self(), 0, VM_PURGABLE_PURGE_ALL, &purgeState);
        malloc_zone_pressure_relief(NULL, 0);
        vm_address_t *zones = NULL;
        unsigned count = 0;
        if (malloc_get_all_zones(mach_task_self(), NULL, &zones, &count) == KERN_SUCCESS && zones) {
            for (unsigned i = 0; i < count; i++) {
                malloc_zone_t *z = (malloc_zone_t *)zones[i];
                if (z) malloc_zone_pressure_relief(z, 0);
            }
        }
    }
}

void vonono_munmap(void *ptr, size_t len) {
    if (ptr && len > 0) {
        madvise(ptr, len, MADV_DONTNEED);
        munmap(ptr, len);
    }
}

static void *vonono_alloc_capture_mmap(size_t len, bool *outFileBacked) {
    if (outFileBacked) *outFileBacked = false;
    // Unlinked file-backed MAP_SHARED buffer in NSTemporaryDirectory:
    // Lives in kernel UBC page cache (0 KB anonymous phys_footprint, instantly evictable)
    // and is unlinked immediately so APFS drops the inode as soon as munmap() runs.
    NSString *tmplStr = [NSTemporaryDirectory() stringByAppendingPathComponent:@"tri-fb-XXXXXX"];
    const char *src = tmplStr.fileSystemRepresentation;
    if (src && src[0]) {
        char tmpl[512];
        strlcpy(tmpl, src, sizeof(tmpl));
        int fd = mkstemp(tmpl);
        if (fd >= 0) {
            unlink(tmpl);
            if (ftruncate(fd, (off_t)len) == 0) {
                void *buf = mmap(NULL, len, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
                close(fd);
                if (buf != MAP_FAILED && buf) {
                    if (outFileBacked) *outFileBacked = true;
                    return buf;
                }
            } else {
                close(fd);
            }
        }
    }
    void *anon = mmap(NULL, len, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANON, -1, 0);
    return (anon != MAP_FAILED) ? anon : NULL;
}

bool vonono_write_cgimage_jpeg(CGImageRef cg, const char *jpeg_path, uint32_t *out_w, uint32_t *out_h) {
    if (!cg || !jpeg_path || !out_w || !out_h) return false;
    *out_w = 0; *out_h = 0;
    @autoreleasepool {
        size_t w = CGImageGetWidth(cg), h = CGImageGetHeight(cg);
        if (w == 0 || h == 0 || w > 32768 || h > 32768) return false;
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:jpeg_path]];
        CGImageDestinationRef dest = url ? CGImageDestinationCreateWithURL((__bridge CFURLRef)url, CFSTR("public.jpeg"), 1, NULL) : NULL;
        if (!dest) return false;
        // Keep Retina MacBooks 100% native 2x crisp; quality 0.80 encodes & decodes ~30% faster
        NSMutableDictionary *opts = [NSMutableDictionary dictionaryWithObject:@(0.80)
                                                                       forKey:(__bridge NSString *)kCGImageDestinationLossyCompressionQuality];
        if (w > 3840 || h > 3840) {
            opts[(__bridge NSString *)kCGImageDestinationImageMaxPixelSize] = @(3840);
        }
        CGImageDestinationAddImage(dest, cg, (__bridge CFDictionaryRef)opts);
        bool wrote = CGImageDestinationFinalize(dest);
        CFRelease(dest);
        if (!wrote) return false;
        *out_w = (uint32_t)w; *out_h = (uint32_t)h;
        return true;
    }
}

bool vonono_cgimage_to_mmap(CGImageRef cg, void **out_ptr, size_t *out_len, uint32_t *out_w, uint32_t *out_h) {
    if (!cg || !out_ptr || !out_len || !out_w || !out_h) return false;
    *out_ptr = NULL; *out_len = 0; *out_w = 0; *out_h = 0;
    @autoreleasepool {
        size_t w = CGImageGetWidth(cg), h = CGImageGetHeight(cg);
        if (w == 0 || h == 0 || w > 32768 || h > 32768) return false;
        size_t len = w * h * 4;
        bool fileBacked = false;
        void *buf = vonono_alloc_capture_mmap(len, &fileBacked);
        if (!buf) return false;
        CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
        CGBitmapInfo bi = (CGBitmapInfo)kCGImageAlphaPremultipliedLast | kCGImageByteOrder32Big;
        CGContextRef ctx = cs ? CGBitmapContextCreate(buf, w, h, 8, w * 4, cs, bi) : NULL;
        if (cs) CGColorSpaceRelease(cs);
        if (!ctx) { vonono_munmap(buf, len); return false; }
        CGContextSetBlendMode(ctx, kCGBlendModeCopy);
        CGContextDrawImage(ctx, CGRectMake(0, 0, (CGFloat)w, (CGFloat)h), cg);
        CGContextRelease(ctx);
        if (fileBacked) {
            mprotect(buf, len, PROT_READ);
        }
        int purgeState = 0;
        vm_purgable_control(mach_task_self(), 0, VM_PURGABLE_PURGE_ALL, &purgeState);
        *out_ptr = buf; *out_len = len; *out_w = (uint32_t)w; *out_h = (uint32_t)h;
        return true;
    }
}

char *vonono_choose_directory(const char *initial_dir) {
    __block char *result = NULL;
    void (^openPanel)(void) = ^{
        @autoreleasepool {
            NSOpenPanel *panel = [NSOpenPanel openPanel];
            panel.canChooseFiles = NO;
            panel.canChooseDirectories = YES;
            panel.allowsMultipleSelection = NO;
            panel.canCreateDirectories = YES;
            if (initial_dir && initial_dir[0]) {
                NSString *nsDir = [NSString stringWithUTF8String:initial_dir];
                if (nsDir && [[NSFileManager defaultManager] fileExistsAtPath:nsDir]) {
                    panel.directoryURL = [NSURL fileURLWithPath:nsDir isDirectory:YES];
                }
            }
            if ([panel runModal] == NSModalResponseOK) {
                NSString *picked = panel.URL.path;
                if (picked.length > 0) {
                    const char *utf8 = picked.UTF8String;
                    if (utf8) result = strdup(utf8);
                }
            }
        }
    };
    if ([NSThread isMainThread]) {
        openPanel();
    } else {
        dispatch_sync(dispatch_get_main_queue(), openPanel);
    }
    return result;
}
