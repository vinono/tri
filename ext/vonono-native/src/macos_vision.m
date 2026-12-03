#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

static CGImageRef vonono_create_cgimage_rgba(
    const unsigned char *rgba,
    size_t width,
    size_t height
) {
    if (!rgba || width == 0 || height == 0) {
        return NULL;
    }
    size_t bytesPerRow = width * 4;
    size_t totalBytes = bytesPerRow * height;
    CGColorSpaceRef colorSpace = CGColorSpaceCreateDeviceRGB();
    if (!colorSpace) {
        return NULL;
    }
    CGDataProviderRef provider =
        CGDataProviderCreateWithData(NULL, rgba, totalBytes, NULL);
    if (!provider) {
        CGColorSpaceRelease(colorSpace);
        return NULL;
    }
    CGBitmapInfo bitmapInfo =
        (CGBitmapInfo)kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big;
    CGImageRef image = CGImageCreate(
        width,
        height,
        8,
        32,
        bytesPerRow,
        colorSpace,
        bitmapInfo,
        provider,
        NULL,
        false,
        kCGRenderingIntentDefault
    );
    CGDataProviderRelease(provider);
    CGColorSpaceRelease(colorSpace);
    return image;
}

char *vonono_vision_ocr_rgba(
    const unsigned char *rgba,
    size_t width,
    size_t height,
    char **err_out
) {
    if (err_out) *err_out = NULL;
    @autoreleasepool {
        CGImageRef cgImg = vonono_create_cgimage_rgba(rgba, width, height);
        if (!cgImg) {
            if (err_out) *err_out = strdup("无法构造 Vision 图像缓冲");
            return NULL;
        }

        VNImageRequestHandler *handler =
            [[VNImageRequestHandler alloc] initWithCGImage:cgImg options:@{}];
        CGImageRelease(cgImg);
        if (!handler) {
            if (err_out) *err_out = strdup("无法初始化 macOS Vision 图像处理器");
            return NULL;
        }

        VNRecognizeTextRequest *request = [[VNRecognizeTextRequest alloc] init];
        request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
        request.usesLanguageCorrection = YES;
        // Fixed zh-Hans / zh-Hant / en-US avoids Vision's slow ~18-script auto-detection pass
        request.recognitionLanguages = @[ @"zh-Hans", @"zh-Hant", @"en-US" ];
        if (@available(macOS 13.0, *)) {
            request.automaticallyDetectsLanguage = NO;
        }

        NSError *error = nil;
        BOOL ok = [handler performRequests:@[ request ] error:&error];
        if (!ok || error) {
            NSString *msg = error.localizedDescription ?: @"Vision 文本识别失败";
            if (err_out) *err_out = strdup(msg.UTF8String);
            return NULL;
        }

        NSArray<VNRecognizedTextObservation *> *obs = request.results;
        if (!obs || obs.count == 0) {
            return strdup("");
        }

        NSArray<VNRecognizedTextObservation *> *sorted =
            [obs sortedArrayUsingComparator:^NSComparisonResult(
                     VNRecognizedTextObservation *a, VNRecognizedTextObservation *b) {
              CGFloat ay = CGRectGetMidY(a.boundingBox);
              CGFloat by = CGRectGetMidY(b.boundingBox);
              CGFloat lineTol = MAX(a.boundingBox.size.height, b.boundingBox.size.height) * 0.45;
              if (fabs(ay - by) <= lineTol) {
                  return a.boundingBox.origin.x < b.boundingBox.origin.x
                             ? NSOrderedAscending
                             : NSOrderedDescending;
              }
              return ay > by ? NSOrderedAscending : NSOrderedDescending;
            }];

        NSMutableArray<NSString *> *lines = [NSMutableArray arrayWithCapacity:sorted.count];
        for (VNRecognizedTextObservation *item in sorted) {
            VNRecognizedText *top = [item topCandidates:1].firstObject;
            if (top && top.string.length > 0) {
                [lines addObject:top.string];
            }
        }

        NSString *joined = [lines componentsJoinedByString:@"\n"];
        return strdup(joined.UTF8String);
    }
}

char *vonono_vision_qr_rgba(
    const unsigned char *rgba,
    size_t width,
    size_t height,
    char **err_out
) {
    if (err_out) *err_out = NULL;
    @autoreleasepool {
        CGImageRef cgImg = vonono_create_cgimage_rgba(rgba, width, height);
        if (!cgImg) {
            if (err_out) *err_out = strdup("无法构造二维码识别图像缓冲");
            return NULL;
        }

        VNImageRequestHandler *handler =
            [[VNImageRequestHandler alloc] initWithCGImage:cgImg options:@{}];
        CGImageRelease(cgImg);
        if (!handler) {
            if (err_out) *err_out = strdup("无法初始化 Vision 二维码处理器");
            return NULL;
        }

        VNDetectBarcodesRequest *request = [[VNDetectBarcodesRequest alloc] init];
        request.symbologies = @[ VNBarcodeSymbologyQR ];

        NSError *error = nil;
        BOOL ok = [handler performRequests:@[ request ] error:&error];
        if (!ok || error) {
            NSString *msg = error.localizedDescription ?: @"Vision 二维码识别失败";
            if (err_out) *err_out = strdup(msg.UTF8String);
            return NULL;
        }

        NSArray<VNBarcodeObservation *> *obs = request.results;
        NSMutableArray<NSDictionary *> *items = [NSMutableArray array];
        if (obs && obs.count > 0) {
            NSArray<VNBarcodeObservation *> *sorted =
                [obs sortedArrayUsingComparator:^NSComparisonResult(
                         VNBarcodeObservation *a, VNBarcodeObservation *b) {
                  CGFloat ay = CGRectGetMidY(a.boundingBox);
                  CGFloat by = CGRectGetMidY(b.boundingBox);
                  if (fabs(ay - by) <= 0.08) {
                      return a.boundingBox.origin.x < b.boundingBox.origin.x
                                 ? NSOrderedAscending
                                 : NSOrderedDescending;
                  }
                  return ay > by ? NSOrderedAscending : NSOrderedDescending;
                }];

            for (VNBarcodeObservation *item in sorted) {
                NSString *payload = item.payloadStringValue;
                if (!payload || payload.length == 0) continue;
                CGRect b = item.boundingBox;
                // Convert Vision bottom-left normalized coords -> top-left normalized coords
                double nx = b.origin.x;
                double ny = 1.0 - b.origin.y - b.size.height;
                double nw = b.size.width;
                double nh = b.size.height;
                [items addObject:@{
                    @"payload": payload,
                    @"x": @(nx),
                    @"y": @(ny),
                    @"width": @(nw),
                    @"height": @(nh),
                }];
            }
        }

        NSData *jsonData = [NSJSONSerialization dataWithJSONObject:items options:0 error:&error];
        if (!jsonData || error) {
            if (err_out) *err_out = strdup("序列化二维码结果失败");
            return NULL;
        }
        NSString *jsonStr = [[NSString alloc] initWithData:jsonData encoding:NSUTF8StringEncoding];
        return strdup(jsonStr.UTF8String);
    }
}

bool vonono_copy_file_to_clipboard(const char *utf8_path) {
    if (!utf8_path || utf8_path[0] == '\0') {
        return false;
    }
    @autoreleasepool {
        NSString *nsPath = [NSString stringWithUTF8String:utf8_path];
        if (!nsPath || ![[NSFileManager defaultManager] fileExistsAtPath:nsPath]) {
            return false;
        }
        NSURL *fileURL = [NSURL fileURLWithPath:nsPath];
        if (!fileURL) {
            return false;
        }
        NSPasteboard *pb = [NSPasteboard generalPasteboard];
        if (!pb) {
            return false;
        }
        [pb clearContents];

        NSPasteboardItem *item = [[NSPasteboardItem alloc] init];
        [item setString:fileURL.absoluteString forType:NSPasteboardTypeFileURL];

        NSString *ext = nsPath.pathExtension.lowercaseString;
        if ([ext isEqualToString:@"gif"]) {
            NSData *gifData = [NSData dataWithContentsOfFile:nsPath];
            if (gifData && gifData.length > 0) {
                [item setData:gifData forType:@"com.compuserve.gif"];
            }
        } else if ([ext isEqualToString:@"png"]) {
            NSData *pngData = [NSData dataWithContentsOfFile:nsPath];
            if (pngData && pngData.length > 0) {
                [item setData:pngData forType:NSPasteboardTypePNG];
            }
        }

        BOOL ok = [pb writeObjects:@[ item ]];
        return ok ? true : false;
    }
}

static NSString *vonono_color_to_hex(NSColor *color) {
    NSColor *srgb = [color colorUsingColorSpace:[NSColorSpace sRGBColorSpace]];
    if (!srgb) return nil;
    int r = (int)llround(fmax(0.0, fmin(1.0, srgb.redComponent)) * 255.0);
    int g = (int)llround(fmax(0.0, fmin(1.0, srgb.greenComponent)) * 255.0);
    int b = (int)llround(fmax(0.0, fmin(1.0, srgb.blueComponent)) * 255.0);
    return [NSString stringWithFormat:@"#%02x%02x%02x", r, g, b];
}

static NSString *vonono_accent_hex_for_appearance(NSAppearanceName name, NSString *fallback) {
    __block NSString *result = fallback;
    NSAppearance *app = [NSAppearance appearanceNamed:name];
    if (!app) return fallback;
    if (@available(macOS 11.0, *)) {
        [app performAsCurrentDrawingAppearance:^{
            NSString *hex = vonono_color_to_hex([NSColor controlAccentColor]);
            if (hex) result = hex;
        }];
    } else {
        NSString *hex = vonono_color_to_hex([NSColor controlAccentColor]);
        if (hex) result = hex;
    }
    return result;
}

char *vonono_system_accent_json(void) {
    @autoreleasepool {
        NSString *lightHex = vonono_accent_hex_for_appearance(NSAppearanceNameAqua, @"#007aff");
        NSString *darkHex = vonono_accent_hex_for_appearance(NSAppearanceNameDarkAqua, @"#0a84ff");
        NSString *json = [NSString stringWithFormat:@"{\"light\":\"%@\",\"dark\":\"%@\"}", lightHex, darkHex];
        return strdup(json.UTF8String);
    }
}

void vonono_free_cstring(char *ptr) {
    if (ptr) {
        free(ptr);
    }
}
