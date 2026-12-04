cask "tri" do
  version "1.1.0"
  sha256 "506928d5e1bc785bf33e39c961eb324feb541d2e354a0b4f2796339f40826a98"

  url "https://github.com/vinono/tri/releases/download/v#{version}/TRI-#{version}-macos-arm64.app.zip"
  name "TRI"
  desc "Native Rust-powered screenshot, scroll capture, GIF, offline OCR, and pin studio"
  homepage "https://github.com/vinono/tri"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: :sonoma
  depends_on arch: :arm64

  app "TRI.app"

  zap trash: [
    "~/Library/Application Support/com.tri.screenshot",
    "~/Library/Caches/com.tri.screenshot",
    "~/Library/Caches/Vonono",
    "~/Library/Preferences/com.tri.screenshot.plist",
  ]

  caveats <<~EOS
    TRI is ad-hoc signed. If macOS Gatekeeper blocks first launch, run:
      xattr -dr com.apple.quarantine /Applications/TRI.app

    Grant Screen Recording permission in:
      System Settings -> Privacy & Security -> Screen Recording
  EOS
end
