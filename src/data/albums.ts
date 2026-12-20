/**
 * The album reviews. Add one entry per album; the page sorts them by the day you listened,
 * so the order here doesn't matter. Nothing else needs touching: the crate, the year strip,
 * the record's grooves and the album's own address (/albums/<slug>) all come from this.
 *
 * Covers go in `public/albums/` (square, around 600px, .webp or .jpg). Leave `cover` out and
 * the page paints a sleeve of its own for the album.
 *
 * Review paragraphs, like the projects' descriptions, may use <strong> and <em>.
 */

export interface Track {
  title: string;
  /** Running time as it's printed on a tracklist: "3:41", or "1:02:10" for the long ones. */
  length: string;
  /** Marked with a dot on the tracklist and a bright groove on the record. */
  favorite?: boolean;
  /** A line of your own about the track, shown under it on the tracklist. */
  note?: string;
}

export interface Review {
  /** The album's address: /albums/<slug>. Lowercase words and dashes. */
  slug: string;
  title: string;
  artist: string;
  /** The year the album came out. */
  year: number;
  /** The day you listened and wrote it up, "2027-01-04". This places it in the crate and on the year strip. */
  listened: string;
  /** Out of 10. Halves are fine. */
  rating: number;
  /** A path under public/, "/albums/blue.webp". */
  cover?: string;
  genres?: string[];
  /** One line that sums it up, shown big at the top of the review. */
  verdict?: string;
  review: string[];
  tracks: Track[];
  /** Where to hear it. */
  link?: string;
}

export const albums: Review[] = [];
