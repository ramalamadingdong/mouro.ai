// --- This year's robots. The one file to edit when the game changes: what students can put on a robot, and what it's called. ---------
// Nothing else on the kickoff pages needs touching. The field, the points and the AI's cards come from the game file, loaded on the board.
// Anything left empty keeps the usual name or part. Robot codes keep working whatever you change here.

const SEASON = {
  game: "BIOCORE 2027",
  /** Parts that make no sense this year, by their key in PARTS (robots.js), like ["winch", "ladder"] when there's nothing to climb. */
  hide: [],
  /** A better name for a part this year, like { dumper: "Bucket" }. */
  names: {},
  /** A better heading, like { get: "Picks up cells" }. The keys are get, hold, move, score, climb and other. */
  headings: {},
  /** New parts. `looks` is the key of the part whose picture to borrow, `job` is the heading it goes under, like
   *  { name: "Net launcher", job: "score", looks: "catapult", motors: 2 }. Names: 40 characters, and no , ; + or | in them. */
  add: [],
};
