---
{
  "title": "Word Ladder Solver – Shortest Path Between Two Words",
  "description": "Free word ladder solver: enter two words of the same length (3 to 7 letters) and get the shortest chain of real words. Common words first, no sign-up.",
  "kind": "tool",
  "tool": "word-ladder-solver",
  "status": "ready",
  "content": {
    "lede": "Find the shortest ladder between two words.",
    "faq_title": "Word ladder questions",
    "faq": [
      {
        "q": "What is a word ladder?",
        "a": "A word puzzle where you turn one word into another by changing one letter at a time, and every word along the way has to be a real word. COLD to WARM is the classic example."
      },
      {
        "q": "Does the solver always find the shortest ladder?",
        "a": "Yes. It checks every ladder one step longer at a time, so the first one that reaches the target is as short as any can be. With \"Prefer common words\" on, it first looks for the shortest ladder made of everyday words and tells you if rarer words would make it shorter."
      },
      {
        "q": "Can I see more than one ladder?",
        "a": "Yes. When several ladders share the shortest length, the summary says how many there are and \"Another ladder\" steps through them, up to 12."
      },
      {
        "q": "Can I share a ladder?",
        "a": "Yes. After you solve, the address in your browser includes both words, for example ?from=cold&to=warm. Anyone who opens that link sees the same puzzle solved."
      },
      {
        "q": "Why does it say no ladder exists?",
        "a": "Some words have no real-word neighbours, or sit in a small group of words that never connects to your target. Check the spelling first; if it is right, the two words simply cannot be joined with this word list."
      },
      {
        "q": "Can I use it for Weaver or Poople?",
        "a": "Yes. Weaver uses four-letter words between two given words, so type both here. For Poople, which always ends at POOP, use the Poople Solver page, which also lets you reveal one step at a time."
      },
      {
        "q": "A game rejected a word from my ladder. What now?",
        "a": "Tap that word in the ladder. The solver skips it and finds the best ladder without it. You can skip several words, and \"Reset skipped words\" brings them back."
      },
      {
        "q": "Is it free, and does it keep my words?",
        "a": "It is free and needs no account. The search runs in your browser; the words you type are not sent to us."
      },
      {
        "q": "Which word lengths are supported?",
        "a": "Words of 3 to 7 letters. Both words must have the same length, because each step only changes a letter, it never adds or removes one."
      }
    ],
    "related_title": "More ladder tools",
    "related": [
      {
        "href": "/poople-solver",
        "label": "Poople Solver",
        "note": "Shortest path to POOP, one hint at a time"
      }
    ],
    "tagline": "Free · No sign-up · Runs in your browser"
  }
}
---
## How to use the word ladder solver

1. Type the word you start from in **From**, for example `COLD`.
2. Type the word you want to reach in **To**, for example `WARM`. It must have the same number of letters, from 3 to 7.
3. Press **Solve**. The shortest chain appears below the form. Each row is one step, and the letter that changed is highlighted, so you can copy the moves straight into your game.
4. If there are several ladders of the same length, press **Another ladder** to see the next one.

If one of the words has a typo, a number, or a different length, the solver tells you what is wrong instead of guessing. The address bar keeps both words, so you can bookmark or share the result.

## How it finds the shortest ladder

Think of every word as a stop on a map, with a road to every word that is one letter different. The solver starts at your first word, visits all of its neighbours, then all of their neighbours, and so on, one ring at a time. The moment it reaches your target, it has found a ladder that no other ladder can beat for length, and it collects every other ladder of that same length.

With **Prefer common words** ticked, the search first uses only everyday words, so you get COLD → CORD → WORD → WARD → WARM rather than a route through rare words. If no common-word ladder exists, it falls back to the full list and says so. If rarer words would make the ladder shorter, it tells you how many steps that would take.

Because the whole search runs in your browser, results appear almost instantly once the word list for that length has loaded.

## Word ladder puzzles you can solve with it

Word ladders are older than most word games. Lewis Carroll published them as **Doublets** in 1879, and the idea lives on in today's daily puzzles:

- **Weaver** gives you two four-letter words and asks you to connect them. Type both words here.
- **Poople** gives you a four-letter word each day and the goal is always POOP. Our [Poople Solver](/poople-solver) is built for it and can hide the answer until you ask for the next step.
- Classroom and puzzle-book ladders, which often use three- to seven-letter words.

## When a game rejects a word

Every game has its own dictionary. Ours combines two lists: everyday words from SCOWL, and the larger ENABLE list for everything else. If your game refuses a step:

- Tap that word in the ladder. The solver skips it and finds the best ladder without it.
- Keep **Prefer common words** ticked; most games accept everyday words.
- Start the ladder one step later: enter the word you are stuck on as **From** and solve again.
