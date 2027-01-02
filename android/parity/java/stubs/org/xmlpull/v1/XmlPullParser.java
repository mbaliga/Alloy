package org.xmlpull.v1;
/** Desktop stand-in. */
public interface XmlPullParser {
    int END_DOCUMENT = 1, START_TAG = 2, END_TAG = 3, TEXT = 4;
    String FEATURE_PROCESS_DOCDECL = "http://xmlpull.org/v1/doc/features.html#process-docdecl";
    int getAttributeCount();
    String getAttributeName(int index);
    String getAttributeValue(int index);
    String getAttributeValue(String namespace, String name);
    String getName();
    String getText();
    int next() throws java.io.IOException;
    void setFeature(String name, boolean value);
    void setInput(java.io.InputStream input, String encoding) throws java.io.IOException;
}
