// SPDX-License-Identifier: AGPL-3.0-only
import SwiftUI
import AlloyCore

struct RootView: View {
    @EnvironmentObject var vm: PreparationViewModel
    var body: some View {
        TabView {
            ModelsView().tabItem { Label("Models", systemImage: "cube") }
            PlateView().tabItem { Label("Plate", systemImage: "square.grid.3x3") }
            GcodeView().tabItem { Label("G-code", systemImage: "checkmark.shield") }
            AboutView().tabItem { Label("About", systemImage: "info.circle") }
        }.tint(Look.accent)
    }
}

/// Shown on every screen that could be mistaken for slicing output.
struct HonestyBanner: View {
    var body: some View {
        Text("This app looks at files and does not slice. What it shows is not approved for printing.")
            .font(.footnote).foregroundColor(.secondary).frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct ModelsView: View {
    @EnvironmentObject var vm: PreparationViewModel
    @State private var picking = false
    var body: some View {
        NavigationStack {
            List {
                Section { HonestyBanner() }.listRowBackground(Color.clear)
                if vm.importing { ProgressView("Reading the models") }
                if !vm.importErrors.isEmpty {
                    Section("Not opened") { ForEach(Array(vm.importErrors.enumerated()), id: \.offset) { Text($0.element).foregroundColor(.red) } }
                }
                if vm.session.models.isEmpty && !vm.importing {
                    Text("No models yet. Add an STL file to see how it fits the plate.").font(.subheadline).foregroundColor(.secondary)
                }
                ForEach(Array(vm.session.models.enumerated()), id: \.element.id) { slot, m in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(vm.session.listTitle(slot)).font(.body)
                        Text(String(format: "%.1f × %.1f × %.1f mm  ·  %d triangles", m.bounds.width, m.bounds.depth, m.bounds.height, m.mesh.triangleCount))
                            .font(.footnote).foregroundColor(.secondary)
                    }
                }.onDelete { idx in idx.map { vm.session.models[$0].id }.forEach(vm.remove) }
            }
            .navigationTitle("Models")
            .toolbar { Button("Import STL") { picking = true }.disabled(vm.importing) }
            .fileImporter(isPresented: $picking, allowedContentTypes: [PreparationViewModel.stlType], allowsMultipleSelection: true) { vm.importModels($0) }
        }
    }
}

struct PlateView: View {
    @EnvironmentObject var vm: PreparationViewModel
    var body: some View {
        NavigationStack {
            // The page scrolls, so that large letters and a phone on its side cut nothing off.
            ScrollView {
                VStack(alignment: .leading, spacing: Look.edge) {
                    HonestyBanner()
                    Picker("Printer", selection: Binding(get: { vm.session.printer }, set: { vm.choosePrinter($0) })) {
                        ForEach(Printer.all.indices, id: \.self) { Text(Printer.all[$0].name).tag($0) }
                    }.pickerStyle(.segmented)
                    if let e = vm.review.error { Text(e).font(.subheadline) }
                    // Colour never carries meaning alone: each part also carries its index label and a stroke pattern.
                    Canvas { ctx, size in
                        let bed = vm.session.volume
                        let scale = min(size.width / CGFloat(bed.bedX), size.height / CGFloat(bed.bedY))
                        let frame = CGRect(x: 0, y: 0, width: CGFloat(bed.bedX) * scale, height: CGFloat(bed.bedY) * scale)
                        ctx.stroke(Path(frame.insetBy(dx: 1, dy: 1)), with: .color(.secondary), lineWidth: 2)
                        for p in vm.review.placements {
                            let r = CGRect(x: CGFloat(p.x) * scale, y: frame.height - CGFloat(p.maxY) * scale,
                                           width: CGFloat(p.width) * scale, height: CGFloat(p.depth) * scale)
                            ctx.stroke(Path(r), with: .color(Look.accent), style: StrokeStyle(lineWidth: 2, dash: p.rotationDegrees == 90 ? [6, 3] : []))
                            ctx.draw(Text(PreparationSession.plateLabel(p.sourceIndex, turned: p.rotationDegrees == 90)), at: CGPoint(x: r.midX, y: r.midY))
                        }
                    }
                    .aspectRatio(1, contentMode: .fit).frame(maxWidth: 480)
                    .accessibilityElement().accessibilityLabel("The plate with \(vm.review.placements.count) of \(vm.session.models.count) models")
                    if !vm.review.placements.isEmpty {
                        Tip(words: vm.review.placements.count == 1 ? "The part fits" : "All \(vm.review.placements.count) parts fit", about: "How parts are laid out",
                            more: "By the room they take on the plate. They are never tilted or stood up. A dashed outline and (90°) mean that a part is turned on the plate.")
                    }
                }.padding(Look.edge)
            }.navigationTitle("Plate of the \(Printer.all[vm.session.printer].name)")
        }
    }
}

struct GcodeView: View {
    @EnvironmentObject var vm: PreparationViewModel
    @State private var picking = false
    var body: some View {
        NavigationStack {
            List {
                Section { HonestyBanner() }.listRowBackground(Color.clear)
                Tip(words: "Checked for the \(Printer.all[vm.session.printer].name)", about: "What is checked",
                    more: "Homing, heaters that go off at the end, and every line and arc on the plate. How far the head may go beside the plate is known for the A1 mini only. The printer is chosen on the Plate tab. A file that passes is not approved for printing by that.")
                if vm.checking { ProgressView("Checking the file") }
                if let check = vm.gcode {
                    Section(check.name) {
                        if let r = check.report {
                            Label(r.isValid ? "The checks passed" : "The checks found a problem",
                                  systemImage: r.isValid ? "checkmark.circle" : "xmark.octagon").font(.headline)
                            // What was found, and then what was not judged.
                            ForEach(r.findings + r.notes, id: \.self) { Text($0).font(.subheadline) }
                        }
                        // The words say it is an error; the colour only repeats it.
                        if let e = check.error { Text("The file was not checked. \(e)").foregroundColor(.red) }
                    }
                }
            }
            .navigationTitle("G-code check")
            .toolbar { Button("Open G-code") { picking = true }.disabled(vm.checking) }
            .fileImporter(isPresented: $picking, allowedContentTypes: PreparationViewModel.gcodeTypes) { vm.inspectGcode($0.map { [$0] }) }
        }
    }
}

struct AboutView: View {
    var body: some View {
        NavigationStack {
            Form {
                Section("What this is") {
                    Text("Looks at models and sliced files before you print them. It is not a port of the Android app: the engine that slices runs only there.")
                }
                Section("Privacy") {
                    Text("This app has no networking, no accounts and counts nothing. The files you choose stay on this device. Where it comes from the App Store or TestFlight, Apple may collect crash reports if your device allows that; the app itself sends nothing.")
                }
                Section("Licence") { Text("GNU AGPL-3.0. Source: github.com/mbaliga/Alloy") }
            }.navigationTitle("About")
        }
    }
}
