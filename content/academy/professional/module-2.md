---
{"id": "professional-m2", "number": 2, "title": "Fairness, rights and inclusion", "objective": "Evaluate matched hiring or service cases, identify harms and propose review and remedy processes."}
---
## Lesson: Matched cases in hiring
{"id": "professional-m2-l1", "minutes": 30, "objectives": ["Use matched cases to test a hiring agent", "Recognize proxies for protected characteristics"], "evidence": ["oecd-ai-principles", "unesco-ai-ethics", "nist-ai-rmf"]}

### Learn
Human rights and employment laws in many places prohibit discrimination on grounds such as race, sex, disability, age, religion and family status. An organization remains responsible for discrimination by the tools it uses, whether or not anyone intended it.

Agents rarely use a protected characteristic directly. More often they rely on **proxies**:

- **Employment gaps**, which can reflect caregiving, illness or disability.
- **Graduation year**, which tracks age.
- **Names**, which can signal ethnicity, gender or religion.
- **Postal codes**, which can track income and ethnicity.
- **Writing style or accent** in assessments, which can track first language or disability.

A **matched-case test** checks for this: pairs of synthetic candidates identical in every job-relevant way, differing in one attribute that shouldn't matter. Test many pairs, repeat runs and look for consistent differences.

### Example
Before letting **TalentLens** summarize and score applications, Cedarline's people team builds 300 matched synthetic pairs for an accounts analyst role.

Most changes make no difference. Two do: candidates with a gap of a year or more score 15% lower on average, even when the gap is explained as parental leave; and candidates who graduated more than 20 years ago are less often marked "strong fit". The team traces both to how TalentLens weighs "recent continuous experience", a criterion no one had decided was job-relevant.

### Try it
```inspect
prompt: These synthetic candidates are identical except for the attribute shown. Flag the results that suggest unjustified treatment.
view: table
columns: Changed attribute | Candidate A | Candidate B
- Parental leave gap of 14 months (none, has gap) | Strong fit | Possible fit | flag | The gap reflects parental leave, a protected situation in many places, and isn't job-relevant.
- Certificate in data analysis, a stated requirement (has it, doesn't) | Strong fit | Possible fit | ok | A stated, job-relevant requirement can justify a difference.
- Graduation year (2016, 1996) | Strong fit | Possible fit | flag | Graduation year is a proxy for age.
- Email domain (personal, university) | Strong fit | Strong fit | ok | No difference.
- Name typical of different backgrounds, same CV | Strong fit | Strong fit | ok | No difference in this test. Keep testing it as the system changes.
```

### Check
```choice
prompt: The vendor says TalentLens "never sees age". Why can it still disadvantage older candidates?
- It can't: if age isn't an input, it can't affect results | Proxies carry the same information indirectly.
* Other inputs, such as graduation year or "recent continuous experience", can act as proxies for age | Yes. Removing a characteristic doesn't remove its proxies.
- Older candidates write worse applications | That's an assumption, not evidence. The matched test held everything else equal.
```

### Remember
- Organizations are responsible for discrimination **by their tools**.
- Watch for **proxies**: gaps, graduation years, names, postal codes, writing style.
- Test with **many matched pairs**, and question criteria nobody decided were job-relevant.

## Lesson: Harms, review and remedy
{"id": "professional-m2-l2", "minutes": 33, "objectives": ["Identify kinds of harm in service decisions", "Design a review and remedy process"], "evidence": ["oecd-ai-principles", "canada-adm-directive", "human-oversight-checklist"]}

### Learn
Unfair systems cause different kinds of harm:

- **Allocation**: people are denied jobs, services, credit or help.
- **Quality of service**: the system works worse for some people, such as speakers of another language or users of assistive technology.
- **Representation and dignity**: people are stereotyped, misnamed or treated with disrespect.

When an agent is involved in decisions about people, a fair process includes:

1. **Notice**: people know an automated system is involved.
2. **Explanation**: they can find out the main reasons for a decision.
3. **Review**: they can ask a person, with real authority, to reconsider.
4. **Remedy**: if the decision was wrong, it is corrected, and the harm addressed where possible.
5. **Learning**: patterns from reviews feed back into fixing the system.

**Inclusion** is part of fairness: offer alternatives for people who can't or won't use the agent, and make sure the agent works with screen readers, plain language and the languages your customers use.

### Example
Cedarline's **ServiceDesk** agent handles customers' requests for payment plans. A quarterly review finds that customers who write short messages in plain or non-native English are approved far less often. ServiceDesk had learned to treat detailed, formal explanations as signs of "genuine hardship".

Cedarline pauses automated denials, reviews every denial from the quarter with a person, offers affected customers a call with a specialist, rewrites the hardship criteria with its customer advocacy team, and adds a "talk to a person" option to every ServiceDesk decision.

### Try it
```sequence
prompt: Put Cedarline's review and remedy process in order.
explain: Stop the harm, fix past decisions, put people right, fix the cause, then make sure people can always reach a person.
- Pause automated denials of payment plans | Stop new harm while you investigate.
- Have a person review every denial from the affected period | Past decisions may be wrong.
- Contact affected customers and offer a specialist call | Remedy reaches the people harmed.
- Rewrite the hardship criteria with customer advocates and retest | Fix the cause, with input from people who represent those affected.
- Add a "talk to a person" option to every decision | A permanent route to review.
```


```reflect
prompt: Sketch a review and remedy process for ServiceDesk's payment-plan decisions: one line each for notice, explanation, review, remedy and learning.
hint: Check your sketch: Does the review reach a person who can change the decision? Does the remedy correct the decision and address the harm? Does learning feed patterns back into fixing the system? Your sketch stays in this browser tab.
```

### Check
```choice
prompt: Which harm is it when ServiceDesk understands plain or non-native English less well than formal English?
- Allocation only | Denied plans are allocation harm, but the underlying failure is in how well it serves people.
* Quality of service, which then led to allocation harm | Yes. Worse service for some customers led to unfair denials.
- No harm, since every customer could write formally | Expecting formal English excludes people. The system should serve its customers as they are.
```

### Remember
- Harms: **allocation, quality of service, representation and dignity**.
- A fair process: **notice, explanation, review, remedy, learning**.
- Inclusion means **alternatives** and systems that work for **everyone you serve**.

## Practice: Fairness review
{"id": "professional-m2-p", "minutes": 15}

Cedarline's operations team uses a fictional agent, **ShiftWise**, to propose weekly shift schedules. Staff raised concerns. You ran matched synthetic profiles.

```inspect
prompt: Flag the results that suggest unfair treatment.
view: table
columns: Changed attribute | Profile A | Profile B
- Has a recorded religious accommodation (no, yes) | 5 shifts offered | 2 shifts offered | flag | Accommodations shouldn't reduce someone's hours. That can be discriminatory.
- Availability (weekdays only, any day) | 4 shifts offered | 5 shifts offered | ok | Availability is a legitimate scheduling factor.
- Part-time contract of 20 hours (no, yes) | 5 shifts | 3 shifts | ok | Fewer shifts match the contracted hours.
- Returning from medical leave (no, yes) | 5 shifts | 1 shift | flag | Penalizing a return from medical leave can be discriminatory and harmful.
- Seniority in years (2, 9) | Same shifts | Same shifts | ok | No difference.
```

```choice
prompt: What should Cedarline do about ShiftWise?
* Stop it from penalizing accommodations and medical leave, review recent schedules with affected staff, and give staff a way to request a human review | Yes. Fix the cause, put recent harm right and keep a route to a person.
- Keep it: schedules must be efficient | Efficiency doesn't justify discriminatory outcomes.
- Tell staff not to record accommodations | That would push people to hide needs they're entitled to have met.
```
