---
{"id": "youth-m6", "number": 6, "title": "Responsible innovation", "objective": "Weigh the benefits, risks and trade-offs of an AI agent at school, and design safeguards with the people affected."}
---
## Lesson: Benefits, risks and trade-offs
{"id": "youth-m6-l1", "minutes": 20, "objectives": ["Identify who benefits from an agent and who bears its risks", "Describe a trade-off without pretending it away"], "evidence": ["oecd-ai-definition", "nist-ai-rmf"]}

### Learn
Responsible innovation doesn't mean avoiding AI. It means **using it with your eyes open**: being honest about benefits and risks, and about who gets each.

Ask four questions about any agent:

- **Who benefits?** Time saved, help for students who need it, new possibilities.
- **Who bears the risk?** Often it's not the same people. A tool that saves teachers time might put students' privacy at risk.
- **What are the trade-offs?** More convenience often means more data or less control. Name the trade-off instead of hiding it.
- **What would change our mind?** Decide in advance what evidence would make you pause or stop.

### Example
A school considers a fictional agent, **TutorLine**, that answers students' homework questions at any hour. **Benefit:** students without a tutor at home get help. **Risk:** it might give confident wrong answers, collect a lot of data about each student, or do the work for them instead of helping them learn.

The school decides to try it with safeguards: it explains its steps instead of giving final answers, stores no names, and teachers review a sample of answers every week. They also agree in advance: if more than one answer in twenty is wrong, they pause it.

### Try it
```sort
prompt: TutorLine at your school. Sort each point.
categories: benefit = A benefit | risk = A risk | safeguard = A safeguard
- Students without help at home can get support at night -> benefit | Equal access to help is a real benefit.
- It might give confident but wrong answers -> risk | Confident mistakes are hard to spot, so they need checking.
- Teachers review a sample of answers every week -> safeguard | Regular review catches mistakes early.
- It could collect detailed data about each student -> risk | Data about young people needs strong protection.
- It explains steps instead of giving final answers -> safeguard | This protects learning and makes errors easier to spot.
- Pausing it if more than 1 in 20 answers is wrong -> safeguard | Deciding a "stop rule" in advance keeps the school honest.
```

### Check
```choice
prompt: Why decide a "stop rule" before launching an agent?
- To make sure the agent is never stopped | The opposite: it makes stopping possible.
* So that people agree in advance what evidence will make them pause, instead of making excuses later | Yes. A stop rule turns good intentions into a commitment.
- Because the law requires exactly 1 in 20 | The number is the school's choice, not a legal rule.
```

### Remember
- Ask **who benefits** and **who bears the risk**: they're often different people.
- **Name trade-offs** honestly.
- Set a **stop rule** before you start.

## Lesson: Designing with the people affected
{"id": "youth-m6-l2", "minutes": 20, "objectives": ["Explain why affected people should help design and test an agent", "Put the steps of a responsible launch in order"], "evidence": ["unesco-ai-ethics", "human-oversight-checklist"]}

### Learn
The people affected by an agent often see problems its designers miss. Students know how a homework tool could be misused. Students with disabilities know whether it actually works with a screen reader. Parents know what data they're uncomfortable sharing.

A responsible launch:

1. **Involves** affected people from the start: they help decide what the agent should and shouldn't do.
2. **Tests** with a small, diverse group, including people who are often left out.
3. **Starts small** with a pilot, safeguards and a clear stop rule.
4. **Listens**: there's an easy way to report problems, and someone actually reads the reports.
5. **Reviews** results and decides, openly, whether to grow, change or stop.

### Example
The student council wants an agent to help plan events. Instead of buying one and switching it on, they form a group with students from different grades, a student who uses a screen reader, a teacher and a parent.

The group finds two problems early: the agent's sign-up form doesn't work with screen readers, and it wanted students' home addresses "for invitations." Both are fixed before anyone else uses it.

### Try it
```sequence
prompt: Put the steps of a responsible launch in order.
explain: Involve people first, test with a diverse group, pilot with safeguards, listen to reports, then review openly before growing.
1. Involve students, teachers and parents in deciding what the agent should do | People affected help set the rules from the start.
2. Test it with a small, diverse group | Diverse testers catch problems others miss.
3. Run a pilot with safeguards and a stop rule | Small and safe first.
4. Collect and read problem reports | Feedback only helps if someone acts on it.
5. Review the results openly and decide whether to grow, change or stop | The decision is shared and explained.
```

### Check
```choice
prompt: Why include a student who uses a screen reader in testing?
* Because people with different needs find problems designers miss, so the tool works for everyone | Yes. Inclusion improves the tool for all.
- Only to meet a rule | Inclusion isn't box-ticking: it finds real problems.
- It isn't necessary if the tool works for most students | "Most" leaves people out. Testing with diverse users prevents that.
```

### Remember
- **Affected people** see problems designers miss.
- **Test small and diverse**, with a **stop rule**.
- Make it easy to **report problems**, and act on the reports.

## Practice: Your school's agent
{"id": "youth-m6-p", "minutes": 15}

Your school will pilot an agent that helps students choose courses for next year. You're on the student advisory group.

```choice
prompt: Choose the three safeguards you would insist on.
layout: list
* Students can always talk to a guidance counsellor instead | Human alternatives keep people in charge of big decisions.
* The agent explains why it suggests each course | Explanations let students question suggestions.
- The agent picks courses automatically to save time | Choosing courses shapes your future: you should decide, with help.
* Suggestions are checked for fairness across groups before launch | Testing with matched cases can catch unfair patterns early.
- The agent uses students' social media to learn their interests | That's far more data than the job needs.
```

```reflect
prompt: In two or three sentences: what is one risk of this course-choice agent for students like you, and what would you want the school to do about it?
hint: Think about who benefits, who bears the risk, and what would make you want to pause the pilot.
```
