---
{"id": "professional-m1", "number": 1, "title": "Governance and responsibility", "objective": "Map organizational roles and escalation authority, and classify decisions by consequence and need for human review."}
---
## Lesson: Who is accountable for an agent?
{"id": "professional-m1-l1", "minutes": 30, "objectives": ["Name the roles involved in governing an AI agent", "Match each responsibility to the role that should hold it"], "evidence": ["nist-ai-rmf", "iso-iec-42001", "governing-agentic-ai"]}

### Learn
When an agent acts for an organization, "the AI did it" is never an answer. Someone must be accountable for each part of its life. Typical roles:

- **Accountable executive**: owns the decision to use the agent and its outcomes. Signs off on risk.
- **Business owner**: owns the process the agent works in, defines its purpose and limits, and decides what it may do.
- **System owner** (often IT or engineering): builds, configures and maintains it, and enforces limits in the system.
- **Operators and reviewers**: supervise it day to day, approve escalated actions and raise problems.
- **Risk, privacy, security and legal**: set requirements, review impact and advise on obligations.
- **People affected**: customers, applicants, employees. They need notice, a way to question decisions and a route to a person.

Governance frameworks put this first. The NIST AI Risk Management Framework, for example, treats **Govern** (roles, policies and accountability) as the function that runs through all the others. A management-system standard such as ISO/IEC 42001 similarly expects defined roles, responsibilities and authorities.

**Escalation authority** is the other half: for each kind of decision, who can approve it, who must be told, and who can stop the agent. If that isn't written down, people discover it during an incident, which is too late.

### Example
Cedarline's finance team deploys **LedgerAssist**, a fictional agent that matches invoices to purchase orders and prepares payments.

Six weeks later, it pays a supplier twice. Finance says IT configured it. IT says finance defined the rules. The vendor says the customer is responsible for its settings. Nobody had been named as business owner, and no one knew who could pause it.

Afterwards, Cedarline writes it down: the CFO is accountable; the accounts-payable manager owns the process; IT owns the system; two senior clerks review escalations; and either the accounts-payable manager or IT on-call can pause LedgerAssist at any time.

### Try it
```sort
prompt: Match each responsibility to the role that should hold it.
categories: exec = Accountable executive | business = Business owner | system = System owner | reviewer = Operators and reviewers
- Decides whether the organization accepts the residual risk of using LedgerAssist -> exec | Accepting risk for the organization sits with the accountable executive.
- Defines which invoices LedgerAssist may process and the payment limits -> business | The process owner decides what the agent may do in their process.
- Enforces the payment limit in the system so the agent can't exceed it -> system | Technical enforcement belongs to the system owner.
- Approves payments that LedgerAssist escalates above the limit -> reviewer | Day-to-day approvals sit with designated reviewers.
- Reviews monthly reports of errors and overrides, and changes the rules -> business | Improving the process is the business owner's job.
- Rotates the agent's credentials and keeps its logs secure -> system | Security of the system is the system owner's responsibility.
```

### Check
```choice
prompt: LedgerAssist pays a supplier twice. Who is accountable for the outcome?
- The AI agent | An agent can't be held accountable. People and the organization are.
- The vendor that supplied the software | The vendor has obligations, but the organization chose to deploy it and set its rules.
* The organization, through the people named for it: the accountable executive and the business owner | Yes. Accountability is assigned to people in the deploying organization.
```

### Remember
- Name an **accountable executive**, a **business owner**, a **system owner** and **reviewers**.
- Write down **escalation authority**: who approves, who is told, who can pause.
- "The AI did it" is never an answer.

## Lesson: Classifying decisions by consequence
{"id": "professional-m1-l2", "minutes": 30, "objectives": ["Classify an agent's decisions by consequence", "Match each class to the level of human review it needs"], "evidence": ["canada-adm-directive", "eu-ai-act", "approval-gates"]}

### Learn
Not every action needs the same oversight. A practical approach is to classify decisions by **consequence** and match each class to a level of human involvement.

Ask about each decision:

- **Who is affected**, and how much? Internal convenience, or someone's job, money, health, housing or rights?
- **Can it be undone**, easily and completely?
- **How many** people or how much value is involved?
- **Is it legally significant**, or a regulated decision?

A simple scheme:

| Consequence | Examples | Human involvement |
|---|---|---|
| Low | Drafting, sorting, internal summaries | Agent acts; people spot-check |
| Moderate | Routine payments under a limit, scheduling | Agent acts within limits; exceptions escalate |
| High | Hiring, credit, benefits, large payments, anything affecting rights | A person decides; the agent may only prepare |

Public frameworks use the same idea. Canada's Directive on Automated Decision-Making scales its requirements with the assessed impact level of a decision, and the EU AI Act places stricter obligations, including human oversight, on systems it classifies as high-risk.

### Example
Cedarline's people team wants **TalentLens**, a fictional agent, to help with recruitment. The team classifies its proposed actions:

- Summarizing applications for recruiters: **low**, with spot-checks.
- Scheduling interviews in slots the candidate picked: **moderate**, within rules.
- Rejecting applicants automatically: **high**. This affects people's livelihoods and is hard to undo, so the team decides TalentLens may **not** reject anyone. It may only prepare summaries for a recruiter who decides.

### Try it
```sort
prompt: Classify each proposed agent action at Cedarline.
categories: low = Low: agent acts, spot-checks | moderate = Moderate: within limits, exceptions escalate | high = High: a person decides
- Summarizing customer emails for the service team -> low | Internal, easily reviewed and reversible.
- Paying a routine invoice of 400 dollars that matches a purchase order -> moderate | Routine and within a limit, with exceptions escalated.
- Rejecting a job applicant -> high | Affects someone's livelihood. A person should decide.
- Denying a customer's request for a hardship payment plan -> high | It affects someone's finances and wellbeing. A person decides.
- Rescheduling an internal meeting room booking -> low | Minor and reversible.
- Changing an employee's pay in the payroll system -> high | Significant and sensitive. A person decides and records it.
```

### Check
```choice
prompt: A team argues that automatic rejections by TalentLens are fine because "a recruiter can always reverse them later". What's the strongest response?
* Rejected applicants rarely see or challenge the decision, so in practice it is hard to undo and should be decided by a person | Yes. Reversible in theory isn't reversible in practice when the people affected never find out.
- Automation is always better than human judgment | Human judgment has flaws too, but high-consequence decisions need accountable people.
- Rejections don't matter because there are many applicants | Each rejection affects a person's livelihood.
```

### Remember
- Classify decisions by **who is affected, reversibility, scale and legal significance**.
- **Low**: act and spot-check. **Moderate**: act within limits. **High**: a person decides.
- "Reversible in theory" isn't the same as **reversible in practice**.

## Practice: Authority map
{"id": "professional-m1-p", "minutes": 15}

Cedarline's customer service team is introducing **ServiceDesk**, a fictional agent that answers customers and processes simple requests. Build its authority map.

```sort
prompt: Who should be able to authorize each action?
categories: agent = The agent alone, within its rules | supervisor = A service supervisor | owner = The business owner, as a policy decision | nobody = Nobody: it must not happen
- Issue a refund under 50 dollars for a documented billing error -> agent | Low value, documented, within a rule the business owner set.
- Issue a refund of 2,000 dollars -> supervisor | Above the agent's limit: a supervisor approves case by case.
- Raise the agent's refund limit from 50 to 500 dollars -> owner | Changing the rules is a policy decision for the business owner.
- Tell a customer their complaint is closed without reading it -> nobody | Closing complaints unread denies people a fair hearing.
- Share one customer's account details with another customer -> nobody | No one can authorize disclosing one customer's data to another.
```

```choice
prompt: ServiceDesk starts behaving oddly at 2 a.m. Who should be able to pause it immediately?
* Designated people on call, without waiting for the executive's approval | Yes. Pausing must be fast and pre-authorized. Restarting can need more approval.
- Only the accountable executive | Waiting for one person can let harm continue for hours.
- Nobody: pausing it would disrupt customers | A pause is a safety control. Disruption is preferable to ongoing harm.
```
