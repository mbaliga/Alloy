/** An error whose words were written for the person, whatever words are in them. The page shows them as they are. */
export class Said extends Error { said = true; }
/** A file that is something else altogether: the page then says what it does open. */
export class NotMap extends Said {}
