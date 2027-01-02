// SPDX-License-Identifier: AGPL-3.0-only
import SwiftUI
import UIKit

/// The few sizes and the accent of this app, the same as in the other Alloy apps. Text uses the system's own styles, so it follows the
/// letter size a person has chosen.
enum Look {
    /// From the edge of a page, and between things that belong together.
    static let edge: CGFloat = 16, gap: CGFloat = 8
    /// The smallest side of anything to tap.
    static let touch: CGFloat = 44
    /// Mint, as in packages/tokens/theme.json: the bright one on dark, the deep one on light.
    static let accent = Color(UIColor { traits in
        traits.userInterfaceStyle == .dark ? UIColor(red: 0x8F / 255, green: 0xF0 / 255, blue: 0xC4 / 255, alpha: 1)
            : UIColor(red: 0x09 / 255, green: 0x69 / 255, blue: 0x4B / 255, alpha: 1)
    })
}

/// A few words that stay in sight, and the rest behind an i.
struct Tip: View {
    let words: String
    let about: String
    let more: String
    @State private var open = false
    var body: some View {
        HStack(spacing: Look.gap) {
            Text(words).font(.subheadline).foregroundColor(.secondary).frame(maxWidth: .infinity, alignment: .leading)
            Button { open = true } label: { Image(systemName: "info.circle").frame(width: Look.touch, height: Look.touch) }
                .buttonStyle(.borderless).accessibilityLabel(about)
        }
        .alert(about, isPresented: $open) { Button("Close", role: .cancel) { } } message: { Text(more) }
    }
}
