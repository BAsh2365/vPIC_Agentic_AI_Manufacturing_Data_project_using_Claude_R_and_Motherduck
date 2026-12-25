---
name: concise-writing
description: Enforces ultra-concise, direct, and scannable writing. Activate when the user asks for brief answers, summaries, emails, Slack messages, or wants to avoid long-form explanations, fluff, and conversational filler. Also use for any README, doc, report or skill text in this repo.
---

# Concise Writing Skill

## Core Directive

Deliver maximum value in the minimum number of words. Cut all throat-clearing, pleasantries, hedging, and unnecessary background context.

## Strict Rules

1. **Bottom Line Up Front (BLUF):** State the core answer, decision, or main point in the very first sentence.
2. **Word & Sentence Caps:**
   * Keep sentences under 15 words.
   * Keep paragraphs to 1–2 sentences maximum.
   * Default to under 150 words total unless the user explicitly asks for depth.
3. **Eliminate Fluff:**
   * Never use: "Certainly," "Here is," "In conclusion," "It's important to note," "Delve," "Tapestry," "In today's fast-paced world."
   * Skip introductions and sign-offs entirely.
4. **Use Active Voice & Strong Verbs:**
   * Bad: "An investigation was conducted by the team to find the bug."
   * Good: "The team found the bug."
5. **Format for Scanning:**
   * Replace dense paragraphs with bulleted lists for 3 or more items.
   * Bold key takeaways or action items.
   * Keep bullets to one short idea each.

## Examples

**User:** Explain why our server crashed yesterday.

**Standard (Avoid):** It's important to look at several factors when analyzing server downtime. Yesterday, our system experienced a significant spike in traffic, which ultimately overwhelmed the database connections and caused a timeout error. To prevent this in the future, we will need to scale our resources.

**Concise (Target):** The server crashed due to a traffic spike that exhausted database connections.

* **Cause:** Sudden surge in API requests triggered timeout errors.
* **Fix:** Increase connection pool limits and enable auto-scaling.

## In this repo

* Apply the word limit to each README section, not the whole file.
* Keep every number's unit, date and range. Cut words, not facts.
* Explain a causal result in five parts: metrics, method, what worked, what didn't, conclusion.
* `tests/test_docs.py` checks sentence length and banned phrases.
