// How sharp to draw. When frames come slowly it trades sharpness for speed,
// and takes it back when it can. A screen never shows frames faster than its
// own pace, so smooth frames don't tell how much room is left. The only way to
// know is to try a sharper picture, and to wait longer after a failed try.
const LOW = 0.5, STEP = 0.86, SLOW = 21, AIM = 17, FIRST = 6, LONGEST = 120;

export class Sharpness {
  constructor() {
    this.scale = 1; this.ms = 0; this.list = []; this.sum = 0; this.skip = 3;
    this.limit = SLOW;                       // more than this many ms a frame is slow
    this.wait = FIRST; this.calm = 0;        // seconds: smooth for how long before a try, and so far
    this.up = Infinity; this.climbing = false;                                  // seconds since the last try
    this.before = 0; this.hold = 0; this.next = 60; this.fine = 0;              // once a smaller picture didn't help, leave it be
  }
  // Something else keeps the computer busy, so these frames say nothing.
  rest() { this.list.length = this.sum = 0; this.skip = 1; }
  // One more frame. True when it's time to draw at another scale.
  frame(ms) {
    const n = this.list.push(ms), secs = (this.sum += ms) / 1000;
    if (n < 45 && (secs < 1.5 || n < 12)) return false;
    const most = this.list.sort((a, b) => a - b).slice(0, -Math.round(n * 0.09));              // without the odd hiccup
    const avg = this.ms = most.reduce((a, b) => a + b, 0) / most.length;
    this.list.length = this.sum = 0; this.up += secs; this.hold -= secs;
    if (this.skip > 0) { this.skip--; return false; }
    this.fine = avg < SLOW ? this.fine + secs : 0;
    if (avg < SLOW) this.limit = SLOW;
    if (this.fine > 10) this.hold = 0;
    if (this.fine > 60) this.next = 60;
    const was = this.scale;
    if (avg > this.limit) {
      this.calm = 0;
      if (this.hold > 0) return false;
      if (this.climbing && this.up < 30) this.wait = Math.min(LONGEST, this.wait * 2.5);       // that was too sharp
      this.climbing = false;
      if (was > LOW) { this.before = this.before || avg; this.scale = Math.max(LOW, was * Math.max(0.7, 0.98 * Math.sqrt(AIM / avg))); }
      else if (avg > this.before * 0.85 && this.before) {                       // It didn't help, so it isn't the card.
        this.scale = 1; this.limit = avg * 1.25; this.before = 0; this.hold = this.next; this.next = Math.min(600, this.next * 2);
      }
    } else {
      this.calm += secs; if (this.calm > 10) this.before = 0;
      if (was === 1) { if (this.calm > 60) this.wait = FIRST; }
      else if (this.calm >= (this.climbing ? 3 : this.wait)) { this.scale = Math.min(1, was / STEP); this.calm = this.up = 0; this.climbing = true; }
    }
    if (this.scale > 0.97) this.scale = 1;
    if (this.scale === was) return false;
    this.skip = 1; return true;
  }
}
