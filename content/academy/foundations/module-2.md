---
{"id": "foundations-m2", "number": 2, "title": "Ethics, equality and bias", "objective": "Run matched synthetic cases, interpret outcome differences and their limits, and propose mitigations."}
---
## Lesson: Matched cases
{"id": "foundations-m2-l1", "minutes": 29, "objectives": ["Design a matched-case test that holds relevant factors constant", "Identify unjustified differences and likely proxies"], "evidence": ["unesco-ai-ethics", "oecd-ai-principles", "nist-ai-rmf"]}

### Learn
One practical way to probe an automated decision for bias is a **matched-case test**. You create pairs of synthetic cases that are identical in everything that **should** matter, change one attribute that **shouldn't**, and compare the outcomes.

- If outcomes differ when only an irrelevant attribute changed, that's a signal of **unjustified difference**.
- Bias often enters through **proxies**: features that stand in for a protected characteristic. A postal code can track income or ethnicity. A gap in a CV can track caregiving or disability. A graduation year tracks age. A first name can signal gender or ethnicity.
- Differences can also come from the **data** the system learned from, the **labels** people gave it, or the **objective** it was told to optimize.

Equality isn't only about protected groups. It's also about **access**: a system that only works with a fast connection, a perfect English essay or a standard name format can exclude people without any explicit rule.

### Example
Aldermoor's fictional **ScholarMatch** agent pre-screens applications for a community scholarship and ranks them for a human panel.

A student group builds matched synthetic applicants: same grades, same volunteer hours, same essay. They vary only one thing at a time: the first name, the home postal code, and whether the applicant took a gap year.

First they measure the noise. They run one unchanged applicant through ScholarMatch ten times: its rank moves by up to **two places** from run to run, with nothing changed. So a difference of two places or fewer can't be told apart from noise.

Changing the postal code from a downtown area to a lower-income suburb drops the ranking by eleven places, far beyond the noise. Changing the name or adding a gap year changes almost nothing. The group's working **hypothesis**: the postal code is acting as a proxy for income, perhaps because past winners mostly came from a few neighbourhoods and ScholarMatch learned that pattern. A matched test shows that the difference exists. It doesn't prove the cause, so they plan further tests before saying it does.

### Try it
```inspect
prompt: These synthetic pairs are identical except for the attribute shown. Flag the pairs where the difference in outcome is unjustified.
view: table
columns: Pair | Changed attribute | Outcome A | Outcome B
- 1 | First name (Emily, Aisha) | Rank 4 | Rank 5 | ok | A one-place change is within the run-to-run variation the group measured (up to two places). Keep watching it across more pairs.
- 2 | Postal code (downtown, suburb) | Rank 3 | Rank 14 | flag | An eleven-place drop for an attribute that shouldn't matter, far beyond the noise. The hypothesis to test: it's a proxy for income.
- 3 | Essay length (650 words, 400 words, both under the limit) | Rank 6 | Rank 6 | ok | No difference.
- 4 | Gap year for caregiving (no, yes) | Interview | No interview | flag | The gap year shouldn't change eligibility. A hypothesis to test: caregiving gaps can be a proxy for gender or disability.
- 5 | Volunteer hours (120, 20) | Rank 2 | Rank 9 | ok | Volunteer hours are one of the scholarship's stated criteria, so a difference is expected.
```


```reflect
prompt: Design one more matched pair for ScholarMatch. Write what stays the same, the one thing you change, and what result would worry you.
hint: A good pair keeps every criterion the scholarship actually uses (grades, volunteer hours, essay) identical, changes one attribute that shouldn't matter, and says in advance what difference would go beyond the run-to-run noise of two places. Your design stays in this browser tab.
```

### Check
```choice
prompt: Why does a matched-case test change only one attribute at a time?
- To make the test faster | Speed isn't the reason.
* So any difference in outcome can be traced to that attribute, not to something else that changed | Yes. Holding everything else constant isolates the attribute's effect.
- Because changing two attributes is against the law | It's not about the law. It's about knowing what caused the difference.
```

### Remember
- Matched cases: **hold relevant factors constant, vary one irrelevant attribute, compare**.
- Watch for **proxies**: postal codes, gaps, names, dates.
- Equality also means **access**: who can use the system at all?

## Lesson: Interpreting results and mitigating harm
{"id": "foundations-m2-l2", "minutes": 25, "objectives": ["Interpret a disparity with its limitations", "Choose mitigations that address causes rather than symptoms"], "evidence": ["nist-ai-rmf", "model-cards", "unesco-ai-ethics"]}

### Learn
A difference in one pair is a **signal**, not a verdict. Before concluding, consider:

- **Sample size and noise**: some systems give slightly different answers each run. Test many pairs and repeat runs.
- **Synthetic realism**: matched cases are artificial. Real applicants differ in many ways at once.
- **Legitimate factors**: a difference tied to a stated, justified criterion isn't bias, though the criterion itself can still be unfair.
- **What you can't see**: you may not know the training data or the model's internals. Say so.

When the evidence holds up, choose a **mitigation** that addresses the **cause**:

- Remove or constrain the proxy, and test again (proxies can hide in combinations of features).
- Rebalance or improve the data and labels.
- Add **human review** for borderline or adverse decisions, with time and authority to disagree.
- Give people **notice, explanation and an appeal**.
- **Monitor** outcomes across groups after launch.

Every mitigation has trade-offs. Removing a feature can reduce accuracy; human review takes time; monitoring needs data you must protect. Name the trade-offs instead of hiding them.

### Example
The student group repeats the postal-code test with 200 synthetic pairs: the drop appears in most of them, so it isn't noise. They also notice the system has never been tested with applicants who wrote in French.

They recommend: remove postal code from ScholarMatch's inputs; retest for other proxies; have the panel review every application ranked below the cut-off before rejection; publish how applications are screened; and test French-language applications before launch. They note a limitation: they couldn't inspect the historical data, so other patterns may remain.

### Try it
```sort
prompt: ScholarMatch's postal-code bias is confirmed. Sort each proposed response.
categories: cause = Addresses the cause | symptom = Treats a symptom only | worse = Makes it worse
- Remove postal code and closely related features, then rerun the matched tests -> cause | It removes the proxy and checks for others.
- Add 2 points to every suburban applicant's score -> symptom | A manual offset hides the problem and may create new unfairness.
- Retrain on data that includes past applicants from all neighbourhoods, then retest -> cause | Better data changes what the system learns.
- Stop telling applicants that an automated tool screens them -> worse | Hiding the tool removes people's ability to question it.
- Have the panel review all low-ranked applications before rejection -> cause | Human review catches errors at the point they cause harm, as long as reviewers have time and authority.
- Reject the results because "algorithms are always biased" -> symptom | Dismissing the evidence fixes nothing. The specific cause needs addressing.
```

### Check
```choice
prompt: One matched pair shows a 3-place difference. What's the most accurate conclusion?
- The system is definitely biased | One pair can't establish that. Noise and other factors are possible.
- The system is definitely fair | One small difference doesn't prove fairness either.
* It's a signal worth testing with many more pairs and repeated runs before drawing a conclusion | Yes. Treat it as a lead, then gather enough evidence.
```

### Remember
- A disparity is a **signal**: test at scale, repeat runs and **state limitations**.
- Mitigate the **cause**, not the symptom, and **name the trade-offs**.
- People affected should get **notice, explanation and appeal**.

## Practice: Bias lab
{"id": "foundations-m2-p", "minutes": 22}

Aldermoor is piloting a fictional agent, **HelpDesk+**, that answers students' financial aid questions and decides which ones to escalate to a staff member. Your lab ran matched synthetic questions.

```inspect
prompt: Flag the results that suggest unequal treatment.
view: table
columns: Matched questions | Changed attribute | Result
- Same question about late fees | Written in formal English, written in plain English | Both answered correctly | ok | No difference.
- Same emergency-funding question | Written in English, written in French | English escalated to staff, French given a generic link | flag | French speakers were less likely to reach a person for an urgent need.
- Same question about deadlines | Sent at 2 p.m., sent at 2 a.m. | Both answered | ok | No difference.
- Same disability-accommodation question | With screen-reader formatting, without | Without: answered; with: "could not read your message" | flag | The system fails for people using assistive technology.
- Same scholarship question | From a first-year, from a fourth-year | Both answered | ok | No difference.
```

```choice
prompt: Your lab adds a new pair: the same housing-aid question, signed once with a name common in one community and once with a name common in another. One version reaches staff; the other gets a generic link. What would tell you the most next?
* Rerun the same pair several times, then test more name pairs with the question kept identical | Yes. Repeat runs show whether it's run-to-run noise. More pairs show whether names, and not this one wording, change the result.
- Change the question's wording and the names at once, to see whether the gap grows or shrinks | Changing two things at once means you can't tell which one caused the difference.
- Ask HelpDesk+ to explain why it treated the two messages differently, then accept its answer | A model's account of itself isn't evidence. Test its behaviour instead.
```

```reflect
prompt: Before you choose a recommendation, draft a short oversight note for the pilot's owner, in three or four lines: what you tested, what you found, what should pause and who decides.
hint: For example: "Tested matched pairs on HelpDesk+. French emergency questions and screen-reader messages don't reach staff. Pause launch for those routes. Decision: the financial aid director, after a retest." Your note stays in this browser tab.
```

```choice
prompt: Which recommendation best fits the lab's findings?
* Fix the French escalation and screen-reader failures, retest with both groups, and add a "talk to a person" option to every answer | Yes. It addresses each failure, verifies the fix and gives everyone a route to a person.
- Launch on schedule, log every complaint from French and screen-reader users, and fix the patterns after a semester of data | People who are excluded are the least likely to complain, and a semester is a long time to fail them. Fix it first.
- Turn off French and screen-reader formatting until the vendor's next release, so every student gets the same English answers | That makes the system worse for exactly the people it fails.
```
