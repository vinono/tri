#import <CoreGraphics/CoreGraphics.h>
#import <Foundation/Foundation.h>
#import <ImageIO/ImageIO.h>
#import <Vision/Vision.h>
#include <poll.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static const int DAEMON_IDLE_TIMEOUT_MS = 15000;

static NSComparisonResult sort_top_to_bottom(CGRect a, CGRect b, CGFloat tol) {
    CGFloat ay = CGRectGetMidY(a), by = CGRectGetMidY(b);
    if (fabs(ay - by) <= tol) {
        return a.origin.x < b.origin.x ? NSOrderedAscending : NSOrderedDescending;
    }
    return ay > by ? NSOrderedAscending : NSOrderedDescending;
}

static bool run_vision_on_cgimage(uint8_t mode, CGImageRef cg, NSData * __strong *outBytes, NSString * __strong *outErr) {
    VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCGImage:cg options:@{}];
    if (!handler) {
        *outErr = @"无法初始化 macOS Vision 处理器";
        return false;
    }
    NSError *error = nil;
    if (mode == 1) {
        VNRecognizeTextRequest *req = [[VNRecognizeTextRequest alloc] init];
        req.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
        req.usesLanguageCorrection = YES;
        req.recognitionLanguages = @[ @"zh-Hans", @"zh-Hant", @"en-US" ];
        if (@available(macOS 13.0, *)) req.automaticallyDetectsLanguage = NO;
        if (![handler performRequests:@[ req ] error:&error] || error) {
            *outErr = error.localizedDescription ?: @"Vision 文本识别失败";
            return false;
        }
        NSArray<VNRecognizedTextObservation *> *sorted = [req.results sortedArrayUsingComparator:^NSComparisonResult(VNRecognizedTextObservation *a, VNRecognizedTextObservation *b) {
            return sort_top_to_bottom(a.boundingBox, b.boundingBox, MAX(a.boundingBox.size.height, b.boundingBox.size.height) * 0.45);
        }];
        NSMutableArray<NSString *> *lines = [NSMutableArray arrayWithCapacity:sorted.count];
        for (VNRecognizedTextObservation *o in sorted) {
            VNRecognizedText *top = [o topCandidates:1].firstObject;
            if (top.string.length > 0) [lines addObject:top.string];
        }
        NSString *joined = [lines componentsJoinedByString:@"\n"];
        *outBytes = [joined dataUsingEncoding:NSUTF8StringEncoding] ?: [NSData data];
        return true;
    }
    if (mode == 2) {
        VNDetectBarcodesRequest *req = [[VNDetectBarcodesRequest alloc] init];
        req.symbologies = @[ VNBarcodeSymbologyQR ];
        if (![handler performRequests:@[ req ] error:&error] || error) {
            *outErr = error.localizedDescription ?: @"Vision 二维码识别失败";
            return false;
        }
        NSArray<VNBarcodeObservation *> *sorted = [req.results sortedArrayUsingComparator:^NSComparisonResult(VNBarcodeObservation *a, VNBarcodeObservation *b) {
            return sort_top_to_bottom(a.boundingBox, b.boundingBox, 0.08);
        }];
        NSMutableArray<NSDictionary *> *items = [NSMutableArray array];
        for (VNBarcodeObservation *o in sorted) {
            if (!o.payloadStringValue.length) continue;
            CGRect b = o.boundingBox;
            [items addObject:@{
                @"payload": o.payloadStringValue,
                @"x": @(b.origin.x),
                @"y": @(1.0 - b.origin.y - b.size.height),
                @"width": @(b.size.width),
                @"height": @(b.size.height),
            }];
        }
        NSData *jsonData = [NSJSONSerialization dataWithJSONObject:items options:0 error:&error];
        if (!jsonData || error) {
            *outErr = @"序列化二维码结果失败";
            return false;
        }
        *outBytes = jsonData;
        return true;
    }
    *outErr = @"unknown mode";
    return false;
}

static bool read_exact_timeout(int fd, void *buf, size_t len, int timeout_ms) {
    uint8_t *p = (uint8_t *)buf;
    size_t got = 0;
    while (got < len) {
        if (timeout_ms >= 0) {
            struct pollfd pfd = { .fd = fd, .events = POLLIN };
            int r = poll(&pfd, 1, got == 0 ? timeout_ms : 10000);
            if (r <= 0) return false;
        }
        ssize_t n = read(fd, p + got, len - got);
        if (n <= 0) return false;
        got += (size_t)n;
    }
    return true;
}

static bool write_all(int fd, const void *buf, size_t len) {
    const uint8_t *p = (const uint8_t *)buf;
    size_t sent = 0;
    while (sent < len) {
        ssize_t n = write(fd, p + sent, len - sent);
        if (n <= 0) return false;
        sent += (size_t)n;
    }
    return true;
}

static void free_raw_pixels(void *info, const void *data, size_t size) {
    (void)info; (void)size;
    free((void *)data);
}

static int run_daemon_loop(void) {
    CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
    if (!cs) return 1;
    CGBitmapInfo bi = (CGBitmapInfo)kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big;

    while (1) {
        @autoreleasepool {
            uint8_t header[9];
            if (!read_exact_timeout(STDIN_FILENO, header, sizeof(header), DAEMON_IDLE_TIMEOUT_MS)) {
                break; // Idle timeout (15s) or EOF -> exit cleanly to release 100% of Vision RAM
            }
            uint8_t mode = header[0];
            uint32_t w = 0, h = 0;
            memcpy(&w, header + 1, 4);
            memcpy(&h, header + 5, 4);
            if (w == 0 || h == 0 || w > 8192 || h > 8192) break;
            size_t byte_len = (size_t)w * (size_t)h * 4;
            void *pixels = malloc(byte_len);
            if (!pixels) break;
            if (!read_exact_timeout(STDIN_FILENO, pixels, byte_len, 10000)) {
                free(pixels);
                break;
            }
            CGDataProviderRef provider = CGDataProviderCreateWithData(NULL, pixels, byte_len, free_raw_pixels);
            CGImageRef cg = provider ? CGImageCreate(w, h, 8, 32, (size_t)w * 4, cs, bi, provider, NULL, false, kCGRenderingIntentDefault) : NULL;
            if (provider) CGDataProviderRelease(provider);
            else free(pixels);

            NSData *payload = nil;
            NSString *err = nil;
            bool ok = false;
            if (cg) {
                ok = run_vision_on_cgimage(mode, cg, &payload, &err);
                CGImageRelease(cg);
            } else {
                err = @"无法构造待识别图像缓冲";
            }

            NSData *respData = ok ? (payload ?: [NSData data]) : ([(err ?: @"Vision 识别失败") dataUsingEncoding:NSUTF8StringEncoding] ?: [NSData data]);
            uint8_t respHead[5];
            respHead[0] = ok ? 1 : 0;
            uint32_t rlen = (uint32_t)respData.length;
            memcpy(respHead + 1, &rlen, 4);
            if (!write_all(STDOUT_FILENO, respHead, sizeof(respHead))) break;
            if (rlen > 0 && !write_all(STDOUT_FILENO, respData.bytes, rlen)) break;
        }
    }
    CGColorSpaceRelease(cs);
    return 0;
}

int main(int argc, const char *argv[]) {
    if (argc >= 2 && strcmp(argv[1], "--daemon") == 0) {
        return run_daemon_loop();
    }
    @autoreleasepool {
        if (argc < 3) {
            fprintf(stderr, "usage: tri-vision --daemon | tri-vision <ocr|qr> <image-path>\n");
            return 2;
        }
        uint8_t mode = strcmp(argv[1], "ocr") == 0 ? 1 : strcmp(argv[1], "qr") == 0 ? 2 : 0;
        if (mode == 0) {
            fprintf(stderr, "unknown mode\n");
            return 2;
        }
        NSString *path = [NSString stringWithUTF8String:argv[2]];
        NSURL *url = path ? [NSURL fileURLWithPath:path] : nil;
        CGImageSourceRef src = url ? CGImageSourceCreateWithURL((__bridge CFURLRef)url, NULL) : NULL;
        CGImageRef cg = src ? CGImageSourceCreateImageAtIndex(src, 0, NULL) : NULL;
        if (src) CFRelease(src);
        if (!cg) {
            fprintf(stderr, "无法读取待识别图像\n");
            return 1;
        }
        NSData *payload = nil;
        NSString *err = nil;
        bool ok = run_vision_on_cgimage(mode, cg, &payload, &err);
        CGImageRelease(cg);
        if (!ok) {
            fprintf(stderr, "%s\n", (err ?: @"Vision 识别失败").UTF8String);
            return 1;
        }
        if (payload.length > 0) fwrite(payload.bytes, 1, payload.length, stdout);
        return 0;
    }
}
