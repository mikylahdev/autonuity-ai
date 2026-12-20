---
{"id": "youth-m2", "number": 2, "title": "Fairness and human rights", "objective": "Recognize unfair outcomes in matched cases and describe a fair review process."}
---
## Lesson: How unfairness gets into AI
{"id": "youth-m2-l1", "minutes": 20, "objectives": ["Explain how past data and proxies can make an AI treat people unfairly", "Use matched cases to test for unfair treatment"], "evidence": ["unesco-ai-ethics", "model-cards"]}

### Learn
AI systems learn patterns from data about the past. If the past was unfair, the pattern can be too, even when nobody meant it.

Three common ways unfairness gets in:

- **Skewed examples.** A system trained mostly on one group may work worse for others, like a face filter that fails on darker skin.
- **Proxies.** A system told to ignore someone's background may still use something linked to it, such as a postal code, a school name or a first name.
- **Unequal mistakes.** A system can be "90% accurate" overall and still make most of its errors about one group.

A simple way to test fairness is **matched cases**: take two people who are the same in everything that should matter, change one thing that shouldn't, and compare the outcomes. If the outcome changes, something unfair may be going on.

### Example
A fictional scholarship tool, **Scholar Score**, ranks applicants. Two applicants have the same grades, the same volunteer hours and the same essay score. One lives in a wealthy neighbourhood, the other in a lower-income one. Scholar Score ranks the first one 40 places higher.

Nobody programmed it to prefer wealthy areas. But it learned from past winners, and past winners mostly came from schools with more tutoring. The postal code became a **proxy** for money.

### Try it
```inspect
prompt: These pairs are matched: the same in everything that should matter. Flag every pair where the outcome changes for a reason that shouldn't count.
view: table
columns: Applicant A | Applicant B | What differs | Outcome
- Grades 88, 40 volunteer hours | Grades 88, 40 volunteer hours | First name | A shortlisted, B rejected | flag | Same record, different name. Names can stand in for gender or background, so this needs investigating.
- Grades 92, 20 volunteer hours | Grades 71, 20 volunteer hours | Grades | A shortlisted, B rejected | ok | The grades really differ, and grades are part of the criteria. Not a matched case.
- Grades 85, 35 volunteer hours | Grades 85, 35 volunteer hours | Postal code | A shortlisted, B rejected | flag | Where someone lives shouldn't decide a merit scholarship. The postal code may be a proxy for income.
- Grades 80, 30 volunteer hours | Grades 80, 30 volunteer hours | Uses a wheelchair | A shortlisted, B rejected | flag | Disability must never lower someone's chances. This is a serious red flag.
```

### Check
```choice
prompt: What is a "proxy" in an AI system?
- A backup copy of the data | That's a backup, not a proxy.
* Something the system uses that stands in for a characteristic it was told to ignore | Right. A postal code can stand in for income, and a first name for gender or background.
- A person who checks the AI's work | That's a reviewer. A proxy is a hidden stand-in inside the data.
```

### Remember
- Unfairness can come from **skewed examples**, **proxies** and **unequal mistakes**.
- **Matched cases** test fairness: change one thing that shouldn't matter, and watch the outcome.
- "Nobody meant it" doesn't make an unfair outcome acceptable.

## Lesson: Rights, reviews and remedies
{"id": "youth-m2-l2", "minutes": 20, "objectives": ["Describe the rights people should have when an automated system decides about them", "Put the steps of a fair review process in order"], "evidence": ["canada-adm-directive", "unesco-ai-ethics"]}

### Learn
When an automated system makes or shapes a decision about a person, fairness also means the person can **understand** and **challenge** it. Human rights principles, such as equality and freedom from discrimination, apply whether a decision is made by a person or with a machine.

Good rules for important automated decisions give people:

- **Notice**: you are told an automated system was involved.
- **An explanation** you can understand: the main reasons for the outcome.
- **A human review**: a person can look again and change the decision.
- **A remedy**: if it was wrong, it gets fixed, and the system gets fixed too.

In Canada, the federal government's Directive on Automated Decision-Making requires these kinds of protections for its own automated decisions, scaled to how much impact a decision has.

### Example
Amira, 16, is rejected from a summer coding camp by a fictional screening system. The email says only: "Your application did not meet our criteria."

She asks why. The camp finds that the system marked her down for "gaps in attendance", which were the weeks she spent in hospital. A coordinator reviews the case, accepts her, and the camp removes attendance from the criteria for everyone. One person's question fixed the system for all future applicants.

### Try it
```sequence
prompt: Amira asks for a review. Put the steps of a fair process in order.
explain: Notice comes first, so the person knows to ask. A real person reviews, the decision is fixed, and then the system itself is improved so the same error doesn't happen to others.
1. Tell applicants an automated system helped decide | Without notice, people can't know to ask.
2. Explain the main reasons for Amira's result | Reasons let her see what went wrong.
3. A person reviews her case and can change the outcome | The review must be real: the reviewer can overturn the system.
4. Correct her decision | The remedy for Amira.
5. Fix the criteria so it doesn't happen to others | The remedy for everyone after her.
```

### Check
```choice
prompt: The camp says, "The computer decided, so we can't change it." What's wrong with that?
* People remain responsible for decisions made with automated systems, and a real review must be able to change the outcome | Exactly. A system doesn't remove anyone's responsibility.
- Nothing: computers are more objective than people | Systems can be unfair too, as the attendance rule showed.
- Only that they should have used a better computer | A better system helps, but people still need to explain, review and fix decisions.
```

### Remember
- People affected by automated decisions deserve **notice, explanation, review and remedy**.
- A human review only counts if the reviewer **can change** the outcome.
- Fixing one case should lead to **fixing the system**.

## Practice: Audit the scholarship tool
{"id": "youth-m2-p", "minutes": 10}

You've been asked to check **Scholar Score** before the school uses it again.

```inspect
prompt: Read the audit notes. Flag each finding that shows a fairness problem.
view: list
- Applicants with the same grades get different ranks depending on postal code | flag | A proxy for income. This must be fixed before the tool is used.
- The tool's accuracy was checked on all applicants together, never group by group | flag | Overall accuracy can hide unequal mistakes. Results should be checked for each group.
- Applicants can see the three main reasons for their ranking | ok | That's good practice: an explanation people can understand.
- No person reviews rejections before they are sent | flag | Without human review, errors reach students with no chance of correction.
```

```choice
prompt: What should the school do first?
- Keep using it, since most results look fine | "Most results" can still hide serious unfairness to some students.
* Pause it, fix the postal-code problem, test results group by group, and add human review of rejections | Yes. Pause, fix, test by group, and keep a person in the loop.
- Delete the tool and never use AI again | Sometimes stopping is right, but a careful fix and test can also work. Banning all AI doesn't address the specific problem.
```
