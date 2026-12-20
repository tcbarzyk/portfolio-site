import { albums, type Review, type Track } from '../../data/albums';
import { demoAlbums } from '../../data/albumsDemo';

/** The made-up albums stand in only while developing, and only until there is a real one. */
export const isDemo = albums.length === 0 && import.meta.env.DEV;

/** Every review, oldest first: the crate reads left to right like a timeline. */
export const reviews: Review[] = (isDemo ? demoAlbums : albums)
  .slice()
  .sort((a, b) => a.listened.localeCompare(b.listened));

/** "3:41" or "1:02:10" in seconds. Anything unreadable counts as three minutes, so a typo can't break the record. */
export function seconds(length: string): number {
  const parts = length.split(':').map(Number);
  if (parts.length < 2 || parts.some((part) => !Number.isFinite(part))) return 180;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

export function clock(total: number): string {
  const whole = Math.max(0, Math.round(total));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = String(whole % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}

export function runtime(tracks: Track[]): number {
  return tracks.reduce((total, track) => total + seconds(track.length), 0);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2027-01-04" as "January 4, 2027". Read as a calendar day, so no time zone moves it. */
export function longDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/** Where in its year a day falls, 0 at the start of January and 1 at the end of December. */
export function shareOfYear(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  return (Date.UTC(year, month - 1, day) - start) / (end - start);
}

export function yearOf(date: string): number {
  return Number(date.slice(0, 4));
}

/** Ratings print as "8" or "8.5". */
export function score(rating: number): string {
  return Number.isInteger(rating) ? String(rating) : rating.toFixed(1);
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
