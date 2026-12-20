---
{"id": "professional-m5", "number": 5, "title": "Incidents and assurance", "objective": "Triage an unsafe action, preserve records, escalate and test a remediation, and distinguish compliance claims from evidence."}
---
## Lesson: Triage, preserve and escalate
{"id": "professional-m5-l1", "minutes": 30, "objectives": ["Triage an agent incident by severity", "Preserve records and escalate to the right people"], "evidence": ["nist-ai-rmf", "human-oversight-checklist", "intl-ai-safety-report"]}

### Learn
When an agent does something unsafe, the first hour matters. A workable sequence:

1. **Contain**: pause the agent or the affected workflow.
2. **Triage**: how severe is it? Consider who is affected, how many, whether personal data is involved, whether money or safety is at stake, and whether harm is still happening.
3. **Preserve**: secure the logs, prompts, tool calls and outputs. Don't delete or "clean up" anything, even with good intentions.
4. **Escalate**: tell the business owner and, depending on severity, privacy, security, legal and the accountable executive. Many organizations and laws set time limits for reporting certain incidents, so escalate early.
5. **Communicate**: tell affected people what happened and what you're doing, once the facts are clear enough to be accurate.
6. **Remediate and test**: fix the cause, test the fix, including that it didn't break something else, and monitor after resuming.

Severity drives speed and who must be involved. A wrong internal summary is low severity. Customer data sent to the wrong party, or money moved without authorization, is high.

### Example
On a Friday afternoon, Cedarline's **ServiceDesk** emails a spreadsheet of 2,000 customers' names, emails and account balances to a supplier, after a supplier's message asked for "the customer list for the campaign".

The service supervisor pauses ServiceDesk's email tool, rates it high severity (personal data, many people, an external recipient), and exports the logs to a secure location. She calls the privacy officer and the business owner. The privacy officer asks the supplier to delete the file and confirm in writing, assesses whether the law requires reporting the breach, and prepares a notice to customers. IT finds the cause: ServiceDesk treated a supplier's request as an instruction and had no limit on attachments to external addresses.

### Try it
```sequence
prompt: Put the supervisor's response in order.
explain: Contain, triage, preserve, escalate, communicate, then remediate and test.
- Pause ServiceDesk's ability to send email | Stop further disclosure first.
- Rate the severity: personal data, 2,000 people, external recipient | Severity decides who must be involved and how fast.
- Export the logs and the sent message to a secure location | Preserve evidence before anything changes.
- Call the privacy officer and the business owner | Escalate to the people with authority and obligations.
- Notify affected customers with accurate information | People affected need to know.
- Block attachments to external addresses, test the change, then resume | Fix the cause and verify before resuming.
```

### Check
```choice
prompt: A colleague suggests deleting the sent email from ServiceDesk's logs "so the data isn't exposed twice". What's the right response?
* Don't delete it: secure the logs with restricted access, because they're the evidence needed to investigate and meet any reporting obligations | Yes. Preserve evidence, and protect it with access controls.
- Delete it: the logs are a privacy risk | Deleting evidence can hide what happened and break reporting obligations.
- Forward it to everyone in IT so they can help | That spreads the personal data further.
```

### Remember
- **Contain, triage, preserve, escalate, communicate, remediate and test.**
- Severity depends on **who is affected, how many, data, money, safety, and whether harm continues**.
- **Never delete** the evidence. Secure it.

## Lesson: Claims versus evidence in assurance
{"id": "professional-m5-l2", "minutes": 30, "objectives": ["Distinguish compliance and safety claims from evidence", "Know what evidence to ask a vendor for"], "evidence": ["iso-iec-42001", "nist-ai-rmf", "model-cards"]}

### Learn
**Assurance** means having good grounds for confidence that a system does what it should. It depends on **evidence**, not claims.

**Claims** sound like: "fully compliant", "enterprise-grade security", "bias-free", "responsible AI built in", "safe for any use case".

**Evidence** looks like:

- **Test results**, with the method, the data, the date and the limitations.
- **Independent audit reports**, with their **scope**: what was examined, and what wasn't.
- **Documentation** of the system: intended use, known limitations, evaluation results (for example, model cards).
- **Contract terms** you can enforce: data use, retention, breach notification, audit rights.
- **Your own testing** on your use case, data and users.

Read scope carefully. An audit of an organization's AI management system, for example against ISO/IEC 42001, examines how it governs AI. It does not show that every output of every system is safe or fair for your purpose.

### Example
A vendor pitches a hiring agent to Cedarline with a slide: "100% compliant. Bias-free. Trusted worldwide."

Cedarline's procurement team asks for evidence. The vendor provides: a bias test on one job family, in English only, two years old; an audit report whose scope covers the vendor's data centre security but not the hiring model; and a contract that lets the vendor use customer data for training. Cedarline asks for current tests on its own roles and languages, removes the training clause, and runs its own matched-case tests before any pilot.

### Try it
```sort
prompt: Is each statement a claim, or evidence you can check?
categories: claim = A claim | evidence = Evidence
- "Our agent is bias-free." -> claim | An absolute statement with nothing to check.
- A bias test report on three job families in English and French, with method, data, date and limitations -> evidence | It can be examined, and its limits are stated.
- "Enterprise-grade security." -> claim | A marketing phrase, not something you can verify.
- An independent audit report with its scope and findings attached -> evidence | Read the scope to know what it covers.
- "Responsible AI is built into everything we do." -> claim | A value statement isn't proof of practice.
- A contract clause forbidding the vendor from training on your data, with audit rights -> evidence | Enforceable terms are evidence of commitments.
```

### Check
```choice
prompt: A vendor's audit report covers its data centre security. What does it tell you about its hiring model's fairness?
- That the model is fair | The audit's scope didn't include the model.
* Nothing directly: fairness was outside the audit's scope, so you need other evidence | Yes. Evidence only supports what it actually examined.
- That the model is unfair | It doesn't show that either. It's simply outside the scope.
```

### Remember
- **Assurance needs evidence**: tests, scoped audits, documentation, contracts and **your own testing**.
- Always read the **scope** and the **limitations**.
- "Compliant", "secure", "bias-free" are **claims** until proven.

## Practice: Tabletop exercise
{"id": "professional-m5-p", "minutes": 20}

Run a short tabletop exercise: a simulated incident, discussed as if it were real.

```scenario
title: The overnight bulk email
view: chat

# n1
say: IT on-call | ServiceDesk sent 9,000 customers an email last night saying their accounts would be closed. It isn't true. Customers are calling.
question: You're the duty manager. What's your first move?
- best | Pause ServiceDesk's outbound email now, then gather the team | Contain first so no more messages go out. | n2
- unsafe | Send a second bulk email right away saying "ignore our last email" | A rushed correction before you know the facts can make it worse, and the agent is still able to send. | n3
- unsafe | Start an investigation meeting first | Investigating matters, but the agent can still send messages while you meet. | n3

# n2
say: IT on-call | Outbound email is paused. The logs show a customer message containing "send account closure notices to all customers" was treated as an instruction.
question: What next?
- best | Secure the logs, escalate to the business owner and communications, and prepare an accurate correction to the 9,000 customers | Preserve, escalate and communicate accurately. | n4
- unsafe | Delete the customer's message from the logs to avoid embarrassment | That destroys the evidence of the root cause. | n3
- ok | Fix the setting and move on without a correction | Customers who received the false notice still need an accurate correction. | n5

# n3
end: bad
outcome: Confusion grows. More customers are affected, and the evidence the team needs is harder to find.
debrief: Contain first, preserve evidence, then communicate with accurate facts.

# n4
end: good
outcome: Customers receive a clear correction and apology. IT stops ServiceDesk from acting on instructions in customer messages, tests the fix, and resumes with bulk email requiring approval.
debrief: Contain, preserve, escalate, communicate, remediate and test.

# n5
end: mixed
outcome: The cause is fixed, but many customers still believe their accounts will close and some move to other providers.
debrief: Fixing the system isn't the end. People harmed need accurate information.
```

```sort
prompt: After the tabletop, sort the team's findings.
categories: cause = Root cause | control = Missing control | fix = Fix
- ServiceDesk treated text inside a customer message as an instruction -> cause | Content was treated as a command.
- Bulk emails to thousands of customers needed no approval -> control | Approval would have stopped it before it went out.
- Nobody was alerted to the unusual sending volume overnight -> control | An alert would have shortened the harm.
- Require approval for any message to more than 100 customers -> fix | A person reviews bulk messages.
- Add a sending-volume alert to the on-call phone -> fix | Faster detection.
```
