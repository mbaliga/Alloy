package com.mbaliga.alloy;

/**
 * How long the printer takes for the moves of a file. A nozzle is not at full speed at once: it speeds up, slows down for each corner, and
 * stands still while the filament is pulled back. Corners are taken as fast as a change of {@link #JERK} in each direction allows.
 */
final class PrintClock {
    /** The jerk of the recipes in this app, in mm/s, and the acceleration of the drives that feed the filament and lift the head, in mm/s². */
    static final double JERK = 9, FEED_ACCELERATION = 1_500;
    /** So many moves are looked at together, which is far longer than any stretch of speeding up. */
    private static final int WINDOW = 512;
    private final double acceleration;
    private final double[] length = new double[WINDOW], speed = new double[WINDOW], corner = new double[WINDOW + 1];
    private int count;
    private double wayX, wayY, seconds;

    PrintClock(double acceleration) { this.acceleration = Math.max(1, acceleration); }

    /** A move over the plate that goes on from the one before without a stop. */
    void move(double dx, double dy, double wanted) {
        double far = Math.hypot(dx, dy);
        if (far < 1e-6) return;
        if (count == WINDOW) pass(WINDOW / 2);
        dx /= far;
        dy /= far;
        corner[count] = count == 0 ? 0 : throughCorner(dx, dy, wanted);
        length[count] = far;
        speed[count] = wanted;
        wayX = dx;
        wayY = dy;
        count++;
    }

    private double throughCorner(double dx, double dy, double wanted) {
        double before = speed[count - 1], fast = Math.min(before, wanted), turn = Math.max(Math.abs(dx - wayX), Math.abs(dy - wayY));
        return turn * fast <= JERK ? fast : JERK / turn;
    }

    /** Filament that is pushed or pulled, or a change of height, for which the head stops. */
    void stopFor(double distance, double wanted) {
        rest();
        seconds += alone(distance, wanted, FEED_ACCELERATION);
    }

    /** All the moves up to here are over and the head stands still. */
    double seconds() {
        rest();
        return seconds;
    }

    private void rest() { pass(count); }

    /** Adds the time of the first {@code done} moves; those after them only say how fast the last of these may still be. */
    private void pass(int done) {
        corner[count] = 0;
        for (int at = count - 1; at >= 0; at--) corner[at] = Math.min(corner[at], Math.sqrt(corner[at + 1] * corner[at + 1] + 2 * acceleration * length[at]));
        for (int at = 0; at < done; at++) {
            double from = corner[at], top = speed[at];
            double to = corner[at + 1] = Math.min(corner[at + 1], Math.sqrt(from * from + 2 * acceleration * length[at]));
            double peak = Math.min(top, Math.sqrt(acceleration * length[at] + (from * from + to * to) / 2));
            double ramps = (2 * peak * peak - from * from - to * to) / (2 * acceleration);
            seconds += (2 * peak - from - to) / acceleration + Math.max(0, length[at] - ramps) / peak;
        }
        // The rest moves to the front, with the speed the last of the finished ones ended at.
        System.arraycopy(length, done, length, 0, count - done);
        System.arraycopy(speed, done, speed, 0, count - done);
        System.arraycopy(corner, done, corner, 0, count - done + 1);
        count -= done;
    }

    private static double alone(double distance, double wanted, double acceleration) {
        double ramps = wanted * wanted / acceleration;
        return distance >= ramps ? distance / wanted + wanted / acceleration : 2 * Math.sqrt(distance / acceleration);
    }
}
