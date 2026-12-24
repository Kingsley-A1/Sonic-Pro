/**
 * Decides how sharp the picture can be. A phone that can't keep up gets a
 * slightly softer picture rather than a jerky one.
 */
const WINDOW = 24;

export class Focus {
  /** Real pixels per page pixel, at most. */
  sharpest: number;
  private lowest = 1;
  private before = 0;
  private was = 0;
  private settled = false;
  private count = -10; // opening a song is busy; don't judge by its first frames
  private late = 0;
  private spent = 0;

  constructor(sharpest = 2) {
    this.sharpest = sharpest;
  }
  /** A new song: forget half-finished counting, keep what was learned. */
  begin() {
    this.count = -10;
    this.late = this.spent = this.before = 0;
  }
  /** Tell it how long each frame took, in ms. True when the sharpness should change now. */
  frame(gap: number, now: number) {
    if (this.settled || ++this.count <= 0) return false;
    this.spent += gap;
    if (gap > 25) this.late++;
    if (this.count < WINDOW) return false;
    const each = this.spent / this.count;
    const slow = this.late > WINDOW / 3;
    this.count = this.late = this.spent = 0;
    if (this.before) {
      // The first look after a change says whether it helped.
      const helped = each < this.before * 0.93;
      this.before = 0;
      if (!helped) {
        // Drawing isn't what is slow. Battery savers, for one, hold phones to 30 frames a second.
        this.sharpest = this.was;
        this.settled = true;
        return true;
      }
    }
    if (!slow || now <= this.lowest) return false;
    this.before = each;
    this.was = now;
    this.sharpest = each > 40 ? this.lowest : Math.max(this.lowest, now - 0.5);
    this.count = -4;
    return true;
  }
}
