package org.xmlpull.v1;
/** Desktop stand-in, for compiling only. */
public interface XmlPullParser {
    int END_DOCUMENT = 1, START_TAG = 2, END_TAG = 3;
    String getAttributeValue(String namespace, String name);
    String getName();
    int next() throws java.io.IOException;
    void setInput(java.io.InputStream input, String encoding);
}
