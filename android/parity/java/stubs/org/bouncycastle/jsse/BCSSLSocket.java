package org.bouncycastle.jsse;
/** Desktop stand-in. */
public interface BCSSLSocket {
    BCExtendedSSLSession getBCSession();
    void setBCSessionToResume(BCExtendedSSLSession session);
}
