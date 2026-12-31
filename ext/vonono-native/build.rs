fn main() {
    #[cfg(target_os = "macos")]
    {
        println!("cargo:rerun-if-changed=src/macos_vision.m");
        println!("cargo:rerun-if-changed=src/vision_helper.m");
        cc::Build::new()
            .file("src/macos_vision.m")
            .flag("-fobjc-arc")
            .compile("vonono_macos_vision");
        // Main TRI binary deliberately omits Vision.framework so Apple's CoreML/Espresso
        // neural OCR weights (~250 MB) never load into TRI's resident process heap.
        println!("cargo:rustc-link-lib=framework=Foundation");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=CoreGraphics");
        println!("cargo:rustc-link-lib=framework=ImageIO");
        println!("cargo:rustc-link-lib=framework=QuartzCore");
        println!("cargo:rustc-link-lib=framework=ScreenCaptureKit");

        // Compile standalone ~50 KB out-of-process Vision OCR/QR helper (`tri-vision`)
        let out_dir = std::path::PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"));
        let helper_bin = out_dir.join("tri-vision");
        let status = std::process::Command::new("clang")
            .args([
                "-O2",
                "-fobjc-arc",
                "-framework",
                "Foundation",
                "-framework",
                "CoreGraphics",
                "-framework",
                "ImageIO",
                "-framework",
                "Vision",
                "src/vision_helper.m",
                "-o",
            ])
            .arg(&helper_bin)
            .status()
            .expect("failed to invoke clang for tri-vision helper");
        assert!(status.success(), "clang failed to build tri-vision helper");
        println!("cargo:rustc-env=TRI_VISION_HELPER_PATH={}", helper_bin.display());
    }
}
