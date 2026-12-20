---
{"id": "junior-m3", "number": 3, "title": "Fairness and representation", "objective": "Notice when missing examples or unfair rules treat people differently, and suggest fairer ones."}
---
## Lesson: When the examples leave people out
{"id": "junior-m3-l1", "minutes": 13, "objectives": ["Explain how missing examples can make AI work worse for some people", "Choose examples that would make a toy classifier fairer"], "evidence": ["unesco-ai-ethics", "oecd-ai-principles"]}

### Learn
AI learns from examples. If the examples mostly show **some** people or things, the AI may work well for them and badly for everyone else. This is called **bias** in the data.

It usually isn't anyone being mean on purpose. It happens when nobody checks **who is missing** from the examples.

The fix starts with a question: **Who is left out?** Then we add better examples, and test again with everyone.

### Example
Brightwater's sports club tries a fictional app, **SportSnap**, that labels photos as "playing" or "watching". It learned from 1,000 photos of games. Later, the club notices that 900 of those photos showed boys playing soccer.

On sports day, SportSnap labels most photos of girls playing soccer as "watching". It also labels Priya's cousin, who plays wheelchair basketball, as "watching". Nobody meant to be unfair. But the app learned that "playing" looks like boys running, because that's what most of its examples showed.

### Try it
```sort
prompt: The club wants to make SportSnap fairer. Which changes would help?
categories: helps = Would help | nohelp = Wouldn't help | harms = Would make it worse
- Add many labelled photos of girls playing soccer -> helps | It needs examples of girls playing to learn that girls play.
- Add photos of people playing wheelchair basketball -> helps | Including more kinds of players helps it recognize them.
- Add 500 more photos of the same boys -> nohelp | More of the same doesn't fix who is missing.
- Remove all the photos of girls -> harms | That would make it even worse at recognizing girls playing.
- Test the app on photos of every team before using it -> helps | Testing with everyone shows who it still gets wrong.
```

### Check
```choice
prompt: Why did SportSnap label girls playing soccer as "watching"?
- Girls don't play soccer | Of course they do! The problem was the examples.
* Most of its examples showed boys playing, so it learned a pattern that left girls out | Yes. Missing examples taught it an unfair pattern.
- Someone programmed it to be mean | Nobody meant to be unfair. The data was unbalanced.
```

### Remember
- Missing examples can make AI **unfair** to the people left out.
- Ask: **who is missing?** Then add better examples and **test with everyone**.

## Lesson: Fair rules for everyone
{"id": "junior-m3-l2", "minutes": 14, "objectives": ["Spot a rule that treats people unfairly", "Suggest a fairer rule"], "evidence": ["unesco-ai-ethics"]}

### Learn
Sometimes unfairness doesn't come from the examples, but from a **rule** someone wrote into the system.

A rule is fair when people who did the same thing get the same result. Sometimes fairness also means giving extra **support** to people who need it, like large print for someone who has trouble seeing.

When you spot an unfair rule, ask: **What is the rule really trying to reward?** Then suggest a rule that rewards that for everyone.

### Example
Brightwater's fictional reading app, **ReadQuest**, gives "reading champion" points. Its rule: you earn points only for books read **on the tablet app**.

Mei reads six paper books from the library. Kofi reads two books on the tablet. Kofi gets more points. The rule was meant to reward reading, but it rewards tablet use instead, and some families don't have a tablet at home.

### Try it
```scenario
title: The reading champion rule
view: plain

# n1
situation: You're on the student council. The teacher asks how to fix ReadQuest's points rule.
question: What do you suggest?
- best | Give points for every book read, on paper or on the tablet | That rewards what the rule was meant to reward, reading, for everyone. | n2
- unsafe | Keep the rule: tablets are the future | The rule leaves out readers who use paper books, including families without a tablet. | n3
- ok | Give fewer points for paper books | Better than nothing, but reading is reading. Why should paper count less? | n4

# n2
end: good
outcome: The class tries the new rule. Mei becomes reading champion, and everyone can earn points.
debrief: A fair rule rewards the thing that matters, for everyone.

# n3
end: bad
outcome: Mei stops logging her books. Some students feel the contest isn't for them.
debrief: Unfair rules push people out. Ask what the rule is really trying to reward.

# n4
end: mixed
outcome: More students join, but paper readers still feel their reading counts less.
debrief: It's better, but people who did the same thing should get the same result.
```

```reflect
prompt: Now make up your own points rule for ReadQuest. Write it, or say it out loud to your grown-up. Who does your rule help? Is anyone still left out?
hint: Test your rule on Mei and Kofi: does the same amount of reading earn the same points? A fair rule can also add support, like counting audiobooks for someone who finds print hard.
```

### Check
```choice
prompt: What made ReadQuest's original rule unfair?
* It rewarded tablet use instead of reading, which left out paper-book readers | Yes. The rule measured the wrong thing.
- Mei read too many books | Reading lots is great! The rule was the problem.
- Points are always unfair | Points can be fair when the rule rewards the right thing for everyone.
```

### Remember
- Unfairness can come from **missing examples** or from an **unfair rule**.
- A fair rule rewards what really matters, **for everyone**.

## Practice: Toy classifier lab
{"id": "junior-m3-p", "minutes": 8}

The club tested SportSnap again after adding new photos. Here are the results.

```inspect
prompt: Flag the results that still look unfair.
view: table
columns: Photo | SportSnap said | What really happened
- Boys playing soccer | Playing | Playing | ok | Correct.
- Girls playing soccer | Playing | Playing | ok | Correct now: the new examples helped.
- Wheelchair basketball | Watching | Playing | flag | Still wrong. It needs more examples of wheelchair sports.
- Kids watching from the bench | Watching | Watching | ok | Correct.
- Girls playing hockey | Watching | Playing | flag | Still wrong. Hockey photos with girls may be missing.
```

```choice
prompt: What should the club do next?
* Add more examples of the sports and players it still gets wrong, then test again | Yes. Keep finding who is missing, fix it and test with everyone.
- Use the app as it is: most results are right now | "Mostly right" still means some players are left out every time.
- Stop testing | Testing is how they found the remaining problems.
```
