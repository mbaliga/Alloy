package com.mbaliga.alloy;

import android.content.res.AssetManager;
import android.graphics.BitmapFactory;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Versioned, offline learning records. UI code renders records; it does not own safety copy. */
public final class LearningCatalog {
    private static final String ASSET = "learn/catalog-v1.json";
    private static final int MAX_BYTES = 192 * 1024;
    private static final int MAX_ARTICLES = 64;
    private static final int MAX_ARTWORK_EDGE_PX = 4096;
    private static final int MIN_START_ARTICLES = 7;
    private static final int MIN_CHEATSHEET_ARTICLES = 12;
    private static final int MIN_TROUBLESHOOT_ARTICLES = 24;
    private static final int MIN_HARD_STOP_ARTICLES = 5;
    private static final int MIN_FAQ_ARTICLES = 9;
    private static final Set<String> KINDS = kinds();

    public static final class Article {
        public final String id, kind, title, summary, safety, scope, source, artwork, visualNote;
        public final List<String> keywords, steps;
        /** Every word on the page, the long way round and cut to its stem. */
        private final Set<String> words = new HashSet<>();

        Article(JSONObject value) {
            id = required(value, "id"); kind = required(value, "kind"); title = required(value, "title");
            summary = required(value, "summary"); safety = required(value, "safety");
            scope = required(value, "scope"); source = required(value, "source");
            artwork = value.optString("artwork", "");
            visualNote = value.optString("visual_note", "").trim();
            if (!id.matches("[a-z0-9][a-z0-9-]{1,63}"))
                throw new IllegalArgumentException("Invalid learning article id: " + id);
            if (!KINDS.contains(kind)) throw new IllegalArgumentException("Unsupported learning article kind: " + kind);
            if (title.length() > 120 || summary.length() > 800 || scope.length() > 1000
                    || source.length() > 1000 || safety.length() > 80 || visualNote.length() > 240)
                throw new IllegalArgumentException("Learning article text exceeds offline UI limits: " + id);
            if (artwork.length() > 0 && !artwork.matches("learn/[a-z0-9][a-z0-9-]{0,63}\\.webp"))
                throw new IllegalArgumentException("Invalid learning artwork path: " + artwork);
            keywords = strings(value.optJSONArray("keywords"));
            steps = strings(value.optJSONArray("steps"));
            if (steps.isEmpty()) throw new IllegalArgumentException("Learning article needs a safe next step: " + id);
            if (keywords.size() > 20 || steps.size() > 8)
                throw new IllegalArgumentException("Learning article has too many fields: " + id);
            for (String keyword : keywords) if (keyword.length() > 80)
                throw new IllegalArgumentException("Learning keyword exceeds UI limit: " + id);
            for (String step : steps) if (step.length() > 500)
                throw new IllegalArgumentException("Learning step exceeds UI limit: " + id);
            // The complete guidance and not just the headline: "hot nozzle" may stand only in the last line.
            for (String word : split(title + " " + summary + " " + scope + " " + keywords + " " + steps + " " + visualNote)) {
                words.add(word);
                words.add(stem(word));
            }
        }

        public boolean matches(String query) {
            for (String word : asked(query)) if (!has(word)) return false;
            return true;
        }

        /** Also while the word is still being typed. */
        private boolean has(String word) {
            String stem = stem(word);
            for (String own : words) if (own.startsWith(word) || (stem.length() > 3 ? own.startsWith(stem) : own.equals(stem))) return true;
            return false;
        }

        /** Whether the page is about most of this, and does not only mention it on the way. */
        private boolean about(List<String> asked) {
            List<String> own = split(title + " " + summary + " " + keywords);
            int about = 0;
            for (String word : asked) if (own.stream().anyMatch(each -> stem(each).equals(stem(word)) || each.startsWith(word))) about++;
            return about * 2 > asked.size();
        }

        /** How many of the words that were asked for are on the page; those in its name or among its keywords count twice. */
        private int hits(List<String> asked) {
            int hits = 0;
            String most = title + " " + keywords;
            for (String word : asked) {
                if (!has(word)) continue;
                hits++;
                for (String own : split(most)) if (stem(own).equals(stem(word))) { hits++; break; }
            }
            return hits;
        }
    }

    /** Words that say nothing about what is wrong. */
    private static final Set<String> SMALL = new HashSet<>(java.util.Arrays.asList(("a an and any are as at be been but by can cannot did do does don for from get gets had has have how "
            + "i in into is it its keep keeps like me my no not of off on or so t s the there they this to too very was what when why will with won doesn isn aren wasn up print prints printing printer wont cant dont doesnt didnt isnt").split(" ")));

    private static List<String> split(String text) {
        ArrayList<String> words = new ArrayList<>();
        for (String word : text.toLowerCase(Locale.US).split("[^\\p{L}\\p{N}]+")) if (!word.isEmpty()) words.add(word);
        return words;
    }

    /** What a question is about. One that holds nothing but small words is taken as it is. */
    private static List<String> asked(String query) {
        List<String> all = split(query == null ? "" : query), kept = new ArrayList<>();
        for (String word : all) if (!SMALL.contains(word)) kept.add(word);
        return kept.isEmpty() ? all : kept;
    }

    /** "strings", "clogged" and "clicking" are the same as "string", "clog" and "click" to somebody who is looking for help. */
    static String stem(String word) {
        String stem = word;
        for (String end : new String[]{"ing", "ed", "es", "s", "y", "e"}) if (stem.endsWith(end) && stem.length() - end.length() >= 3) {
            stem = stem.substring(0, stem.length() - end.length());
            break;
        }
        int last = stem.length() - 1;
        return last >= 3 && stem.charAt(last) == stem.charAt(last - 1) && "aeiouls".indexOf(stem.charAt(last)) < 0 ? stem.substring(0, last) : stem;
    }

    /** The pages closest to a question that no page answers as a whole, best first; the most usual ones where nothing is close. */
    public List<Article> nearest(String query, int most) {
        List<String> asked = asked(query);
        ArrayList<Article> near = new ArrayList<>(), usual = new ArrayList<>();
        for (Article article : articles) {
            if (article.hits(asked) > 0) near.add(article);
            if ("troubleshoot".equals(article.kind) && !"Hard stop".equals(article.safety)) usual.add(article);
        }
        near.sort((one, other) -> other.hits(asked) - one.hits(asked));
        ArrayList<Article> chosen = near.isEmpty() ? usual : near;
        return Collections.unmodifiableList(new ArrayList<>(chosen.subList(0, Math.min(most, chosen.size()))));
    }

    public final int version;
    public final List<Article> articles;

    private LearningCatalog(int version, List<Article> articles) {
        this.version = version;
        this.articles = Collections.unmodifiableList(articles);
    }

    public static LearningCatalog load(AssetManager assets) throws IOException {
        if (assets == null) throw new IOException("Learning assets are unavailable");
        LearningCatalog catalog;
        try (InputStream input = assets.open(ASSET)) { catalog = parse(read(input)); }
        for (Article article : catalog.articles) {
            if (article.artwork.length() == 0) continue;
            try (InputStream input = assets.open(article.artwork)) {
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeStream(input, null, bounds);
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0
                        || bounds.outWidth > MAX_ARTWORK_EDGE_PX
                        || bounds.outHeight > MAX_ARTWORK_EDGE_PX)
                    throw new IOException("Learning artwork is invalid for " + article.id);
                // Inspecting image bounds keeps an incomplete or corrupt offline visual
                // from surfacing later as an empty teaching card.
            } catch (IOException artworkError) {
                throw new IOException("Learning artwork could not be loaded for " + article.id + ": "
                        + article.artwork, artworkError);
            }
        }
        return catalog;
    }

    static LearningCatalog parse(byte[] bytes) throws IOException {
        try {
            JSONObject root = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
            int version = root.getInt("schema_version");
            if (version != 1) throw new IOException("Unsupported learning catalog version: " + version);
            required(root, "scope");
            JSONArray values = root.getJSONArray("articles");
            if (values.length() == 0 || values.length() > MAX_ARTICLES)
                throw new IOException("Learning catalog article count is out of range");
            ArrayList<Article> articles = new ArrayList<>();
            HashSet<String> ids = new HashSet<>();
            for (int i = 0; i < values.length(); i++) {
                Article article = new Article(values.getJSONObject(i));
                if (!ids.add(article.id)) throw new IOException("Duplicate learning article id: " + article.id);
                articles.add(article);
            }
            validateReleaseContract(articles, ids);
            return new LearningCatalog(version, articles);
        } catch (Exception error) {
            throw new IOException("Invalid learning catalog: " + error.getMessage(), error);
        }
    }

    public List<Article> ofKind(String kind) {
        ArrayList<Article> results = new ArrayList<>();
        for (Article article : articles) if (kind.equals(article.kind)) results.add(article);
        return results;
    }

    /**
     * Search all of Learn, with stop-now advice ahead of routine recovery.
     * An empty query intentionally returns only hard-stop cards, not the entire
     * troubleshooting library; this keeps urgent safety guidance visible while
     * the reader decides what to search for.
     */
    public List<Article> searchTroubleshooting(String query) {
        String needle = query == null ? "" : query.trim();
        boolean empty = needle.isEmpty();
        ArrayList<Article> results = new ArrayList<>();
        for (Article article : articles) {
            if (!"troubleshoot".equals(article.kind) || !"Hard stop".equals(article.safety)) continue;
            if ((empty || article.matches(needle)) && !results.contains(article)) results.add(article);
        }
        if (!empty) {
            for (Article article : articles)
                if (!results.contains(article) && article.matches(needle)) results.add(article);
            // When to stop comes first, where that is what was asked about; then what the page is about before a page that only mentions it.
            List<String> asked = asked(needle);
            results.sort(java.util.Comparator.comparing((Article article) -> !("Hard stop".equals(article.safety) && article.about(asked)))
                    .thenComparing(article -> -article.hits(asked)).thenComparing(article -> !"troubleshoot".equals(article.kind)));
        }
        return Collections.unmodifiableList(results);
    }

    private static String required(JSONObject object, String key) {
        String value = object.optString(key, "").trim();
        if (value.length() == 0) throw new IllegalArgumentException("Missing " + key);
        return value;
    }

    private static Set<String> kinds() {
        HashSet<String> result = new HashSet<>();
        result.add("start");
        result.add("cheatsheet");
        result.add("troubleshoot");
        result.add("faq");
        return Collections.unmodifiableSet(result);
    }

    /**
     * v1 is a beginner safety feature, not a generic article feed. Keeping its
     * coverage floor in the runtime parser prevents an incomplete content
     * update from degrading the offline experience after CI has already run.
     */
    private static void validateReleaseContract(List<Article> articles, Set<String> ids)
            throws IOException {
        int starts = 0, cheatsheets = 0, troubleshooting = 0, hardStops = 0, faqs = 0;
        for (Article article : articles) {
            if ("start".equals(article.kind)) starts++;
            if ("cheatsheet".equals(article.kind)) cheatsheets++;
            if ("troubleshoot".equals(article.kind)) troubleshooting++;
            if ("faq".equals(article.kind)) faqs++;
            if ("Hard stop".equals(article.safety)) hardStops++;
        }
        if (starts < MIN_START_ARTICLES || cheatsheets < MIN_CHEATSHEET_ARTICLES
                || troubleshooting < MIN_TROUBLESHOOT_ARTICLES || hardStops < MIN_HARD_STOP_ARTICLES
                || faqs < MIN_FAQ_ARTICLES
                || !ids.contains("universal-hard-stop") || !ids.contains("connection-not-confirmed")) {
            throw new IOException("Learning catalog does not meet the v1 safety coverage contract");
        }
    }

    private static List<String> strings(JSONArray values) {
        ArrayList<String> result = new ArrayList<>();
        if (values == null) return result;
        for (int i = 0; i < values.length(); i++) {
            String value = values.optString(i, "").trim();
            if (value.length() > 0) result.add(value);
        }
        return Collections.unmodifiableList(result);
    }

    private static byte[] read(InputStream input) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[4096]; int total = 0, count;
        while ((count = input.read(buffer)) >= 0) {
            total += count;
            if (total > MAX_BYTES) throw new IOException("Learning catalog exceeds size limit");
            output.write(buffer, 0, count);
        }
        return output.toByteArray();
    }
}
