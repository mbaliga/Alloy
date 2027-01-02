package com.mbaliga.alloy;

import android.content.Context;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.List;
import java.util.function.Consumer;

/**
 * What a printer can take, in plain words: the materials by how well they print, the ways to feed them and the spools. What Bambu Lab says
 * to the letter, with its source, opens with a tap.
 */
final class WhatFits {
    private final Context context;
    private final Look look;
    private final LinearLayout page;
    private final Consumer<String> open;

    /** @param open shows an address of Bambu Lab in the browser */
    WhatFits(Context context, Look look, LinearLayout page, Consumer<String> open) {
        this.context = context;
        this.look = look;
        this.page = page;
        this.open = open;
    }

    /** @param size the room to print in
     *  @param name whether the page is about several printers */
    void add(PrinterCapabilityCatalog.Printer printer, String size, boolean name) {
        if (name) {
            TextView title = look.title(printer.name, Look.TITLE);
            Look.heading(title);
            under(title, page.getChildCount() < 3 ? Look.GROUP : 2 * Look.GROUP);
        }
        under(look.text(size, Look.NAME, look.ink), name ? 4 : Look.GAP);
        under(look.words(printer.plain, look.dim), 4);
        for (PrinterCapabilityCatalog.Fit fit : PrinterCapabilityCatalog.Fit.values()) {
            boolean first = true;
            for (PrinterCapabilityCatalog.Material material : printer.materials) {
                if (material.fit != fit) continue;
                if (first) group(fit.words);
                first = false;
                row(material.name, material.plain, view -> detail(material.name, material.amsLiteStatus.isEmpty() ? material.sourceUrl : material.amsLiteSourceUrl,
                        new Facts(context, look).add("Bambu Lab says", material.bambuStatus).add("In the AMS lite", material.amsLiteStatus.isEmpty() ? "Not listed" : material.amsLiteStatus).add("To know", material.note)));
            }
        }
        group("Ways to feed it");
        for (PrinterCapabilityCatalog.FeedRoute route : printer.feedRoutes)
            row(route.title, route.plain, view -> detail(route.title, route.sourceUrl, new Facts(context, look).add("State", route.state).add("To know", route.note)));
        group("Spools");
        for (PrinterCapabilityCatalog.SpoolForm spool : printer.spoolForms)
            row(spool.title, spool.plain, view -> detail(spool.title, spool.sourceUrl,
                    new Facts(context, look).add("What it is", spool.form).add("Where it goes", spool.compatibleRoutes).add("Size", spool.geometry).add("State", spool.state).add("To know", spool.note)));
        group("Where this comes from");
        row("The fine print", "All that Bambu Lab says about spools and feeders", view -> detail("The fine print", printer.sourceUrl, lines(printer)));
    }

    private Facts lines(PrinterCapabilityCatalog.Printer printer) {
        Facts facts = new Facts(context, look).add("Nozzle", printer.nozzle).add("Plate", printer.bed);
        List<String> all = printer.spoolGuidance;
        for (String each : all) facts.say(each);
        return facts.note("From " + printer.source + ", read " + printer.reviewed + ". Alloy does not send to this printer yet.");
    }

    private void group(String name) {
        TextView heading = look.mark(name);
        Look.heading(heading);
        under(heading, Look.GROUP);
    }

    private void row(String name, String beside, View.OnClickListener tapped) { page.addView(look.opens(name, beside, tapped), Column.wide(look)); }

    private void under(View view, int gap) {
        LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(-1, -2);
        place.topMargin = look.dp(gap);
        page.addView(view, place);
    }

    private void detail(String name, String address, Facts facts) {
        Sheet sheet = new Sheet(context, look).setTitle(name).setView(facts.scrolling());
        if (!address.isEmpty()) sheet.setPositiveButton("Open at Bambu Lab", (dialog, which) -> open.accept(address));
        sheet.setNegativeButton("Close", null).show();
    }
}
