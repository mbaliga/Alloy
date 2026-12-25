package com.mbaliga.alloy;

import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.widget.ArrayAdapter;
import android.widget.ListView;
import android.widget.TextView;

/**
 * A dialog with a few words above a list. Android's own builder shows either a message or a list, and silently drops the list when it is
 * given both, so the words go in as the head of the list and scroll with it.
 */
final class ListDialog {
    private final AlertDialog.Builder builder;
    private final ListView list;
    private DialogInterface.OnClickListener picked;
    private boolean closes;

    ListDialog(Context context, CharSequence title, CharSequence text) {
        builder = new AlertDialog.Builder(context).setTitle(title);
        list = new ListView(builder.getContext());
        list.setDivider(null);
        TextView words = new TextView(builder.getContext());
        words.setText(text);
        words.setTextSize(14f);
        words.setTextColor(context.getColor(R.color.alloy_light_dim));
        float density = context.getResources().getDisplayMetrics().density;
        words.setPadding(Math.round(24 * density), Math.round(8 * density), Math.round(24 * density), Math.round(8 * density));
        list.addHeaderView(words, null, false);
        builder.setView(list);
    }

    /** Picking one closes the dialog. */
    ListDialog setItems(CharSequence[] items, DialogInterface.OnClickListener listener) {
        picked = listener;
        closes = listener != null;
        list.setAdapter(new ArrayAdapter<>(builder.getContext(), android.R.layout.simple_list_item_1, items));
        return this;
    }

    /** Picking one marks it and leaves the dialog open. */
    ListDialog setSingleChoiceItems(CharSequence[] items, int checked, DialogInterface.OnClickListener listener) {
        picked = listener;
        list.setAdapter(new ArrayAdapter<>(builder.getContext(), android.R.layout.simple_list_item_single_choice, items));
        list.setChoiceMode(ListView.CHOICE_MODE_SINGLE);
        if (checked >= 0) list.setItemChecked(checked + list.getHeaderViewsCount(), true);
        return this;
    }

    ListDialog setPositiveButton(CharSequence text, DialogInterface.OnClickListener listener) { builder.setPositiveButton(text, listener); return this; }
    ListDialog setNegativeButton(CharSequence text, DialogInterface.OnClickListener listener) { builder.setNegativeButton(text, listener); return this; }
    ListDialog setNeutralButton(CharSequence text, DialogInterface.OnClickListener listener) { builder.setNeutralButton(text, listener); return this; }

    AlertDialog show() {
        AlertDialog dialog = builder.create();
        list.setOnItemClickListener((parent, view, position, id) -> {
            int item = position - list.getHeaderViewsCount();
            if (item < 0) return;
            if (picked != null) picked.onClick(dialog, item);
            if (closes) dialog.dismiss();
        });
        dialog.show();
        return dialog;
    }
}
