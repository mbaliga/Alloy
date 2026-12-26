package android.util;

import java.io.IOException;
import java.io.InputStream;
import javax.xml.stream.XMLInputFactory;
import javax.xml.stream.XMLStreamConstants;
import javax.xml.stream.XMLStreamException;
import javax.xml.stream.XMLStreamReader;
import org.xmlpull.v1.XmlPullParser;

/** Desktop stand-in: the JDK's own reader behind Android's interface. Like Android's, it gives local names. */
public final class Xml {
    public static XmlPullParser newPullParser() { return new Reader(); }

    private static final class Reader implements XmlPullParser {
        private XMLStreamReader reader;

        @Override public void setFeature(String name, boolean value) { }
        @Override public void setInput(InputStream input, String encoding) throws IOException {
            XMLInputFactory factory = XMLInputFactory.newInstance();
            factory.setProperty(XMLInputFactory.SUPPORT_DTD, false);
            factory.setProperty(XMLInputFactory.IS_SUPPORTING_EXTERNAL_ENTITIES, false);
            try { reader = factory.createXMLStreamReader(input, encoding); }
            catch (XMLStreamException error) { throw new IOException(error); }
        }
        @Override public int next() throws IOException {
            try {
                while (reader.hasNext()) {
                    int event = reader.next();
                    if (event == XMLStreamConstants.START_ELEMENT) return START_TAG;
                    if (event == XMLStreamConstants.END_ELEMENT) return END_TAG;
                    if (event == XMLStreamConstants.CHARACTERS) return TEXT;
                }
                return END_DOCUMENT;
            } catch (XMLStreamException error) { throw new IOException(error); }
        }
        @Override public String getName() { return reader.hasName() ? reader.getLocalName() : null; }
        @Override public String getText() { return reader.getText(); }
        @Override public int getAttributeCount() { return reader.getAttributeCount(); }
        @Override public String getAttributeName(int index) { return reader.getAttributeLocalName(index); }
        @Override public String getAttributeValue(int index) { return reader.getAttributeValue(index); }
        @Override public String getAttributeValue(String namespace, String name) {
            for (int index = 0; index < reader.getAttributeCount(); index++)
                if (reader.getAttributeLocalName(index).equals(name)) return reader.getAttributeValue(index);
            return null;
        }
    }
}
