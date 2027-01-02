package javax.microedition.khronos.egl;

public interface EGL10 {
int EGL_RED_SIZE=1,EGL_GREEN_SIZE=2,EGL_BLUE_SIZE=3,EGL_ALPHA_SIZE=4,EGL_DEPTH_SIZE=5,EGL_STENCIL_SIZE=6,EGL_SAMPLE_BUFFERS=7,EGL_SAMPLES=8,EGL_NONE=9,EGL_RENDERABLE_TYPE=10; boolean eglChooseConfig(EGLDisplay d,int[] a,EGLConfig[] c,int n,int[] m); boolean eglGetConfigAttrib(EGLDisplay d,EGLConfig c,int a,int[] v);
}
