package com.mbaliga.alloy;

/**
 * Where the 3D view looks from, as plain sums with nothing of Android in them, so that what ends up on screen can be checked on a desk.
 * Matrices are column by column, the way OpenGL takes them. The bed is X and Y in millimetres, Z is up.
 */
final class ViewCamera {
    static final float MIN_ZOOM = 0.45f;
    static final float MAX_ZOOM = 4.5f;
    private static final float STEEPEST = 1.35f;
    private static final float RADIANS_PER_PIXEL = 0.009f;
    private static final float NEAR_MM = 0.2f;
    private static final float FAR_MM = 6_000f;
    /** Room left around a path that is looked at from above. */
    private static final float MARGIN = 1.12f;
    private static final float SMALLEST_PATH_MM = 12f;

    /** What there is to look at. The numbers are filled in by the view for each frame. */
    static final class Subject {
        int width = 1;
        int height = 1;
        /** The middle of what is framed, and its longest side. */
        float centerX;
        float centerY;
        float centerZ;
        float lookAtZ;
        float distance = 315f;
        float fieldOfView = 42f;
        /** Looking straight down at the paths of one layer: left, front, right and back of the paths where they are drawn, and their height. */
        boolean topDown;
        float[] paths;
        float pathZ;
    }

    private float yaw = -0.55f;
    private float pitch = 0.55f;
    private float zoom = 1f;
    /** How far the point that is looked at has been moved from the middle of the subject, in millimetres. */
    private float movedX;
    private float movedY;
    private float movedZ;

    /** Back to the middle at normal size, from the same side. */
    synchronized void fit() {
        zoom = 1f;
        movedX = movedY = movedZ = 0f;
    }

    synchronized void look(float newYaw, float newPitch) {
        fit();
        yaw = newYaw;
        pitch = newPitch;
    }

    synchronized void turn(float newYaw) { yaw = newYaw; }

    synchronized void zoomBy(float factor) {
        if (Float.isFinite(factor) && factor > 0f) zoom = clamp(zoom * factor, MIN_ZOOM, MAX_ZOOM);
    }

    synchronized void orbit(float pixelsX, float pixelsY) {
        yaw += pixelsX * RADIANS_PER_PIXEL;
        pitch = clamp(pitch + pixelsY * RADIANS_PER_PIXEL, -STEEPEST, STEEPEST);
    }

    /** Two fingers moved over the screen: what is under them goes with them, from whichever side it is seen. */
    synchronized void pan(Subject subject, float pixelsX, float pixelsY) {
        float[][] view = place(subject);
        float[] eye = view[0], target = view[1], right = view[2], up = view[3];
        double away = Math.sqrt(square(eye[0] - target[0]) + square(eye[1] - target[1]) + square(eye[2] - target[2]));
        float millimetres = (float) (2d * away * Math.tan(Math.toRadians(subject.fieldOfView) / 2d) / Math.max(1, subject.height));
        movedX += (-right[0] * pixelsX + up[0] * pixelsY) * millimetres;
        movedY += (-right[1] * pixelsX + up[1] * pixelsY) * millimetres;
        movedZ += (-right[2] * pixelsX + up[2] * pixelsY) * millimetres;
    }

    synchronized float yaw() { return yaw; }
    synchronized float pitch() { return pitch; }
    synchronized float zoom() { return zoom; }

    /** The one matrix that takes a point on the bed to the screen. */
    synchronized float[] matrix(Subject subject) {
        float[][] view = place(subject);
        float aspect = Math.max(0.1f, subject.width / (float) Math.max(1, subject.height));
        return times(perspective(subject.fieldOfView, aspect), lookFrom(view[0], view[1], view[3]));
    }

    /** The eye, the point it looks at, and which way is right and up on the screen. */
    private float[][] place(Subject subject) {
        float[] target, eye;
        float[] upright = {0f, 0f, 1f};
        if (subject.topDown) {
            float[] box = subject.paths;
            boolean known = box != null && box[2] >= box[0] && box[3] >= box[1];
            float x = known ? (box[0] + box[2]) / 2f : subject.centerX, y = known ? (box[1] + box[3]) / 2f : subject.centerY;
            float wide = known ? Math.max(SMALLEST_PATH_MM, box[2] - box[0]) : 180f, deep = known ? Math.max(SMALLEST_PATH_MM, box[3] - box[1]) : 180f;
            float aspect = Math.max(0.1f, subject.width / (float) Math.max(1, subject.height));
            float half = Math.max(deep / 2f, wide / 2f / aspect) * MARGIN;
            float above = (float) (half / Math.tan(Math.toRadians(subject.fieldOfView) / 2d)) / zoom;
            target = new float[]{x + movedX, y + movedY, subject.pathZ};
            eye = new float[]{target[0], target[1], subject.pathZ + Math.min(FAR_MM * 0.9f, above)};
            upright = new float[]{0f, 1f, 0f};
        } else {
            float distance = subject.distance / Math.max(MIN_ZOOM, zoom), level = distance * (float) Math.cos(pitch);
            target = new float[]{subject.centerX + movedX, subject.centerY + movedY, subject.lookAtZ + movedZ};
            eye = new float[]{target[0] + (float) Math.sin(yaw) * level, target[1] + (float) Math.cos(yaw) * level,
                    subject.centerZ + movedZ + (float) Math.sin(pitch) * distance};
        }
        float[] forward = unit(new float[]{target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]});
        float[] right = unit(cross(forward, upright));
        return new float[][]{eye, target, right, cross(right, forward)};
    }

    /** A point or a direction as it is seen from a side of the model: how far to the right, how far up and how far towards the eye. */
    static float[] seenFrom(float yaw, float pitch, float x, float y, float z) {
        float level = x * (float) Math.sin(yaw) + y * (float) Math.cos(yaw), sine = (float) Math.sin(pitch), cosine = (float) Math.cos(pitch);
        return new float[]{y * (float) Math.sin(yaw) - x * (float) Math.cos(yaw), z * cosine - level * sine, level * cosine + z * sine};
    }

    /** Left, front, right and back of everything the file prints, in the file's own coordinates; null when it prints nothing. */
    static float[] bounds(java.util.List<Slicer.Layer> layers) {
        float[] box = {Float.MAX_VALUE, Float.MAX_VALUE, -Float.MAX_VALUE, -Float.MAX_VALUE};
        if (layers != null) for (Slicer.Layer layer : layers) for (Slicer.Segment segment : layer.segments) {
            if (segment == null || segment.a == null || segment.b == null) continue;
            box[0] = Math.min(box[0], Math.min(segment.a.x, segment.b.x));
            box[1] = Math.min(box[1], Math.min(segment.a.y, segment.b.y));
            box[2] = Math.max(box[2], Math.max(segment.a.x, segment.b.x));
            box[3] = Math.max(box[3], Math.max(segment.a.y, segment.b.y));
        }
        return box[2] < box[0] ? null : box;
    }

    /**
     * What to add to a point of the file to land on the model as it is shown. Both engines put the middle of the model on the middle of the
     * plate and its underside on the plate, while the view keeps the coordinates of the model's own file.
     */
    static float[] fileToModel(MeshModel model, float bedX, float bedY) {
        if (model == null) return new float[3];
        return new float[]{(model.minX + model.maxX) / 2f - bedX / 2f, (model.minY + model.maxY) / 2f - bedY / 2f, model.minZ};
    }

    /** Only the size counts: the model is put in the middle of the plate when it is sliced, wherever its file has it. */
    static boolean fits(MeshModel model, float bedX, float bedY, float bedZ) {
        return model.maxX - model.minX <= bedX + 0.01f && model.maxY - model.minY <= bedY + 0.01f && model.maxZ - model.minZ <= bedZ + 0.01f;
    }

    /** A finger that moved no further than the phone calls a touch is still a tap. */
    static boolean isDrag(float pixelsX, float pixelsY, int touchSlop) { return Math.hypot(pixelsX, pixelsY) > touchSlop; }

    /** Where a point lands: left to right and top to bottom in pixels, and how deep, or null behind the camera. */
    static float[] onScreen(float[] matrix, int width, int height, float x, float y, float z) {
        float w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
        if (w < 0.0001f) return null;
        return new float[]{((matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / w + 1f) * width * 0.5f,
                (1f - (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / w) * height * 0.5f,
                (matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14]) / w};
    }

    private static float[] perspective(float fieldOfView, float aspect) {
        float f = (float) (1d / Math.tan(Math.toRadians(fieldOfView) / 2d));
        float[] m = new float[16];
        m[0] = f / aspect;
        m[5] = f;
        m[10] = (FAR_MM + NEAR_MM) / (NEAR_MM - FAR_MM);
        m[11] = -1f;
        m[14] = 2f * FAR_MM * NEAR_MM / (NEAR_MM - FAR_MM);
        return m;
    }

    private static float[] lookFrom(float[] eye, float[] target, float[] up) {
        float[] f = unit(new float[]{target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]}), s = unit(cross(f, up)), u = cross(s, f);
        return new float[]{s[0], u[0], -f[0], 0f, s[1], u[1], -f[1], 0f, s[2], u[2], -f[2], 0f, -dot(s, eye), -dot(u, eye), dot(f, eye), 1f};
    }

    private static float[] times(float[] a, float[] b) {
        float[] out = new float[16];
        for (int column = 0; column < 4; column++) for (int row = 0; row < 4; row++)
            for (int k = 0; k < 4; k++) out[column * 4 + row] += a[k * 4 + row] * b[column * 4 + k];
        return out;
    }

    private static float[] cross(float[] a, float[] b) {
        return new float[]{a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]};
    }

    private static float dot(float[] a, float[] b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

    private static float[] unit(float[] a) {
        float length = Math.max(1e-6f, (float) Math.sqrt(dot(a, a)));
        return new float[]{a[0] / length, a[1] / length, a[2] / length};
    }

    private static double square(double value) { return value * value; }
    private static float clamp(float value, float low, float high) { return Math.max(low, Math.min(high, value)); }
}
