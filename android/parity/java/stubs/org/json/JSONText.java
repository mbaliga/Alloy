package org.json;

import java.util.List;
import java.util.Map;

/** Reads and writes JSON for the two stand-ins. */
final class JSONText {
    private final String text;
    private int at;

    JSONText(String text) { this.text = text; }

    Object document() throws JSONException {
        Object value = value();
        space();
        if (at != text.length()) throw new JSONException("trailing text at " + at);
        return value;
    }

    private Object value() throws JSONException {
        char next = peek();
        if (next == '{') {
            JSONObject object = new JSONObject();
            at++;
            if (peek() == '}') { at++; return object; }
            while (true) {
                if (peek() != '"') throw new JSONException("no key at " + at);
                String key = string();
                if (peek() != ':') throw new JSONException("no colon at " + at);
                at++;
                object.put(key, value());
                if (closed('}')) return object;
            }
        }
        if (next == '[') {
            JSONArray array = new JSONArray();
            at++;
            if (peek() == ']') { at++; return array; }
            while (true) {
                array.put(value());
                if (closed(']')) return array;
            }
        }
        if (next == '"') return string();
        int start = at;
        while (at < text.length() && ",]} \n\r\t".indexOf(text.charAt(at)) < 0) at++;
        String word = text.substring(start, at);
        if ("true".equals(word)) return true;
        if ("false".equals(word)) return false;
        if ("null".equals(word)) return JSONObject.NULL;
        try {
            if (word.matches("-?\\d{1,18}")) {
                long number = Long.parseLong(word);
                if (number == (int) number) return (int) number;
                return number;
            }
            return Double.valueOf(word);
        } catch (NumberFormatException error) { throw new JSONException("unexpected " + word); }
    }

    private boolean closed(char end) throws JSONException {
        char next = peek();
        at++;
        if (next == end) return true;
        if (next != ',') throw new JSONException("no comma at " + at);
        return false;
    }

    private String string() throws JSONException {
        StringBuilder out = new StringBuilder();
        at++;
        while (at < text.length()) {
            char next = text.charAt(at++);
            if (next == '"') return out.toString();
            if (next != '\\') { out.append(next); continue; }
            char escaped = text.charAt(at++);
            int plain = "bfnrt".indexOf(escaped);
            if (escaped == 'u') { out.append((char) Integer.parseInt(text.substring(at, at + 4), 16)); at += 4; }
            else out.append(plain < 0 ? escaped : "\b\f\n\r\t".charAt(plain));
        }
        throw new JSONException("string has no end");
    }

    private char peek() throws JSONException {
        space();
        if (at >= text.length()) throw new JSONException("text ends early");
        return text.charAt(at);
    }

    private void space() { while (at < text.length() && Character.isWhitespace(text.charAt(at))) at++; }

    static void write(StringBuilder out, Object value) {
        if (value instanceof JSONObject) {
            String comma = "{";
            for (Map.Entry<String, Object> entry : ((JSONObject) value).entries().entrySet()) {
                out.append(comma); comma = ",";
                quote(out, entry.getKey());
                write(out.append(':'), entry.getValue());
            }
            out.append(",".equals(comma) ? "}" : "{}");
        } else if (value instanceof JSONArray) {
            List<Object> items = ((JSONArray) value).entries();
            out.append('[');
            for (int index = 0; index < items.size(); index++) { if (index > 0) out.append(','); write(out, items.get(index)); }
            out.append(']');
        } else if (value instanceof String) quote(out, (String) value);
        else if (value instanceof Float || value instanceof Double) {
            double number = ((Number) value).doubleValue();
            if (number == (long) number) out.append((long) number); else out.append(number);
        } else out.append(value);
    }

    private static void quote(StringBuilder out, String value) {
        out.append('"');
        for (int index = 0; index < value.length(); index++) {
            char next = value.charAt(index);
            if (next == '"' || next == '\\' || next == '/') out.append('\\').append(next);
            else if (next < 0x20) out.append(String.format("\\u%04x", (int) next));
            else out.append(next);
        }
        out.append('"');
    }
}
