package android.opengl;

public class GLES20 {
public static final int GL_BLEND=1;public static final int GL_COLOR_BUFFER_BIT=1;public static final int GL_COMPILE_STATUS=1;public static final int GL_DEPTH_BUFFER_BIT=1;public static final int GL_DEPTH_TEST=1;public static final int GL_FLOAT=1;public static final int GL_FRAGMENT_SHADER=1;public static final int GL_LEQUAL=1;public static final int GL_LINES=1;public static final int GL_LINK_STATUS=1;public static final int GL_ONE_MINUS_SRC_ALPHA=1;public static final int GL_SRC_ALPHA=1;public static final int GL_TRIANGLES=1;public static final int GL_TRIANGLE_STRIP=1;public static final int GL_VERTEX_SHADER=1;public static final int GL_ARRAY_BUFFER=1;public static final int GL_STATIC_DRAW=1;public static void glAttachShader(int a,int b){}
public static void glBlendFunc(int a,int b){}
public static void glClear(int a){}
public static void glClearColor(float a,float b,float c,float d){}
public static void glCompileShader(int a){}
public static int glCreateProgram(){return 0;}
public static int glCreateShader(int a){return 0;}
public static void glDeleteShader(int a){}
public static void glDepthFunc(int a){}
public static void glDepthMask(boolean b){}
public static void glDisable(int a){}
public static void glDisableVertexAttribArray(int a){}
public static void glDrawArrays(int a,int b,int c){}
public static void glEnable(int a){}
public static void glEnableVertexAttribArray(int a){}
public static int glGetAttribLocation(int a,String b){return 0;}
public static String glGetProgramInfoLog(int a){return null;}
public static void glGetProgramiv(int a,int b,int[] c,int d){}
public static String glGetShaderInfoLog(int a){return null;}
public static void glGetShaderiv(int a,int b,int[] c,int d){}
public static int glGetUniformLocation(int a,String b){return 0;}
public static void glLinkProgram(int a){}
public static void glShaderSource(int a,String b){}
public static void glUniform1f(int a,float b){}
public static void glUniform1i(int a,int b){}
public static void glUniformMatrix4fv(int a,int b,boolean c,float[] d,int e){}
public static void glUseProgram(int a){}
public static void glVertexAttribPointer(int a,int b,int c,boolean d,int e,java.nio.Buffer f){}
public static void glViewport(int a,int b,int c,int d){}

public static void glVertexAttribPointer(int a,int b,int c,boolean d,int e,int f){}
public static void glGenBuffers(int n,int[] a,int b){a[b]=1;}
public static void glBindBuffer(int a,int b){}
/** What was handed to the graphics chip last, in bytes. */
public static int kept;
public static void glBufferData(int a,int b,java.nio.Buffer c,int d){kept=b;if(c.remaining()*4!=b)throw new IllegalArgumentException("size "+b+" of "+c.remaining()*4);}
}
