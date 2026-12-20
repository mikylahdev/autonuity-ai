---
{"id": "senior-m5", "number": 5, "title": "Human agency and independence", "objective": "Accept, question or refuse an automated recommendation, and choose trusted support."}
---
## Lesson: Accept, question or refuse
{"id": "senior-m5-l1", "minutes": 10, "objectives": ["Decide whether to accept, question or refuse an automated recommendation"], "evidence": ["unesco-ai-ethics", "oecd-ai-principles"]}

### Learn
Automated systems make many **recommendations**: "Upgrade your plan", "Turn on automatic refills", "Buy this too", "We recommend this product for you."

You always have three choices:

- **Accept** it, if it clearly helps you.
- **Question** it: "Why this? Who benefits? What happens if I say no? Is there a cheaper or simpler option?"
- **Refuse** it, politely and without explanation if you like.

A recommendation is not an instruction. Sometimes it's useful, and sometimes it's mainly designed to sell. You decide.

### Example
Harold's internet provider's chat assistant says: "Based on your usage, we recommend our Premium Plus plan." It costs twice as much as his current plan.

Harold asks, "Why?" The assistant says the plan has faster speeds. Harold uses the internet for email and video calls, which work fine now. He refuses the upgrade and keeps his plan.

### Try it
```sort
prompt: What would you do with each recommendation?
categories: accept = Accept | question = Question it first | refuse = Refuse
- Your phone suggests installing a security update from the phone's maker -> accept | Security updates from your phone's maker are generally worth installing.
- A shopping site says "People who bought this also bought..." -> question | It may be useful, or it may just be selling. Decide whether you need it.
- An insurance chatbot recommends a plan that costs twice as much -> question | Ask why, and compare with what you actually need.
- A pop-up says "Your computer is infected! Call this number now!" -> refuse | That's a common scam. Close it, and ask someone you trust if you're worried.
- Your pharmacy app offers automatic refill reminders -> accept | Reminders can be helpful. You can turn them off later.
```

### Check
```choice
prompt: A website recommends a product "picked just for you". What does that mean?
- You must buy it | A recommendation is never an obligation.
* It's a suggestion: you can accept, question or refuse it | Yes. You decide.
- It's certain to be the best one for you | It may simply be the one the website wants to sell.
```

### Remember
- You can **accept**, **question** or **refuse** any recommendation.
- Ask: **Why this? Who benefits? What if I say no?**

## Lesson: Choosing trusted support
{"id": "senior-m5-l2", "minutes": 10, "objectives": ["Choose support that helps without taking over", "Keep control of your own accounts"], "evidence": ["unesco-ai-ethics"]}

### Learn
Asking for help is smart. Good help leaves **you in charge**.

Trusted support can come from family, friends, a librarian, a community centre, your bank branch, your doctor or a facilitator.

Some ways of helping keep you independent:

- Someone **shows you how**, and you do it yourself.
- You use **your own** password, and change it if you've ever shared it.
- Your bank can set up **specific, limited** help, such as a trusted contact, instead of sharing your login.

Be careful of anyone, known or unknown, who **wants control**: asks for your passwords, discourages you from talking to others, or rushes you to sign something.

Big legal decisions, such as a power of attorney, deserve time and advice from a lawyer or another qualified, independent person.

### Example
A friendly new neighbour offers to "take care of all your online banking" for Rosa. "Just give me your password," he says.

Rosa thanks him, but decides she'd rather learn. She joins a free digital skills session at the library, where a volunteer shows her how to check her balance on her own phone. She also asks her bank about setting up her daughter as a trusted contact.

### Try it
```scenario
title: Help with the tablet
view: plain

# n1
situation: Your new tablet has arrived, and you'd like help setting it up. Three people offer.
question: Whose help do you choose?
- best | The library volunteer, who offers to show you how in a free session | Yes. They help you learn, and you stay in control. | n2
- unsafe | A caller who says they're "from tech support" and offers to set it up remotely | Unexpected tech-support calls are a common scam. Remote access gives them control of your device. | n3
- ok | Your nephew, who offers to set it all up and keep your passwords "so you don't forget" | He means well, but keeping your passwords leaves him in control. Ask him to show you how instead. | n4

# n2
end: good
outcome: You set up the tablet with the volunteer beside you, and choose your own passwords.
debrief: Help that teaches you keeps you independent.

# n3
end: bad
outcome: The "support" caller installs software that lets him see everything on your tablet. Your bank helps you secure your accounts.
debrief: Don't let anyone who contacted you out of the blue take control of your device.

# n4
end: mixed
outcome: The tablet works, but you can't change settings without calling your nephew, and he has all your passwords.
debrief: Accept help, but keep your own passwords. Ask helpers to show you how.
```

### Check
```choice
prompt: A helper says, "Just give me your password and I'll handle everything." What's the best response?
* "Thank you, but I'd rather you show me how, so I can do it myself" | Yes. You keep control of your own accounts.
- Give them the password: they're being kind | Kindness doesn't require your password. Sharing it gives them control.
- Never ask anyone for help again | Asking for help is good. Choose help that keeps you in charge.
```

### Remember
- Good help **teaches you** and leaves **you in charge**.
- Keep your **own passwords**. Use **limited, specific** help from your bank.
- Take time and advice before **big legal decisions**.

## Practice: My decision, my way
{"id": "senior-m5-p", "minutes": 5}

```scenario
title: The automatic upgrade
view: chat

# n1
say: Phone company assistant | Great news! We've selected you for our Gold plan. It will start automatically next month unless you opt out.
question: What do you do?
- best | Ask what it costs and what changes, then decide | Yes. Question it before accepting. | n2
- unsafe | Do nothing: it's probably fine | Doing nothing means accepting a change you haven't checked. | n3

# n2
say: Phone company assistant | The Gold plan costs 30 dollars more each month and adds international calling.
question: You don't make international calls. What do you do?
- best | Opt out, and keep your current plan | Yes. Refusing is your right. | n4
- ok | Ask a family member to look at it with you first | Good to get support. You can still decide no. | n4

# n3
end: bad
outcome: Your bill goes up by 30 dollars a month for something you don't use.
debrief: "Automatic unless you opt out" still needs your attention. Question it.

# n4
end: good
outcome: You keep your plan and your money.
debrief: You questioned the recommendation and made your own decision.
```

```choice
prompt: Which question is most useful when an automated system recommends something?
* "Who benefits if I say yes?" | Yes. It helps you see whether the recommendation is for you or for the seller.
- "How fast can I say yes?" | Speed helps the seller, not you.
- "Should I stop thinking about it?" | Your thinking is what protects you.
```
