---
{"id": "senior-m2", "number": 2, "title": "Trust and verification", "objective": "Check a message against sources you already trust, and confirm it independently."}
---
## Lesson: Check the source
{"id": "senior-m2-l1", "minutes": 10, "objectives": ["Compare a message with sources you already trust"], "evidence": ["what-is-ai", "unesco-ai-ethics"]}

### Learn
Today, anyone can use AI to write a message that looks official, with a logo, perfect spelling and a polite tone. A good-looking message is **not proof** that it's real.

To decide whether to trust a message, compare it with **sources you already trust**:

- letters and statements you've received before from the organization;
- the phone number **on the back of your card** or on an official bill;
- the organization's website, **typed in yourself**, not reached through a link in the message;
- a person you know and can contact directly.

If the message says something your trusted sources don't, be careful.

### Example
Amara receives an email that looks like it's from her bank. It says her account will be closed today unless she "confirms her identity" through a link, including her card number and PIN.

She takes out her last paper statement. On the back it says: "We will never ask for your PIN by email, text or phone." The email asks for exactly that. Amara deletes it and calls her bank using the number on her card, just to be sure. Her account is fine.

### Try it
```sort
prompt: Amara compares the email with her bank's statement. For each part of the email, does it fit with what her bank says, or not?
source: Amara's bank statement | We will never ask for your PIN or full card number by email, text or phone. Questions? Call the number on the back of your card.
source: The bank's website, typed in by Amara | Account changes are always confirmed by letter. We never close accounts without written notice.
categories: fits = Fits with her trusted sources | conflicts = Conflicts with her trusted sources
- "Enter your PIN to confirm your identity." -> conflicts | The bank says it never asks for your PIN this way.
- "Your account will be closed today." -> conflicts | The bank says it never closes accounts without written notice.
- "Questions? Call the number on the back of your card." -> fits | That matches the statement, but use the number on your actual card, not one in the email.
- "Enter your full card number here." -> conflicts | The bank never asks for this by email.
```

### Check
```choice
prompt: A message has the right logo and perfect spelling. Does that mean it's real?
- Yes: fakes always have mistakes | AI can now write fake messages without any mistakes.
* No: compare it with sources you already trust | Yes. Looks can be copied. Check what it says against what you know.
- Only if it arrived in the morning | The time it arrives doesn't tell you anything.
```

### Remember
- **Good-looking** isn't the same as **real**.
- Compare messages with **sources you already trust**: your statements, your card, the website you type yourself.

## Lesson: Confirm it independently
{"id": "senior-m2-l2", "minutes": 10, "objectives": ["Use an independent channel to confirm a message"], "evidence": ["unesco-ai-ethics"]}

### Learn
**Independent confirmation** means checking through a route the message didn't give you.

- **Don't** click links, call numbers or reply to addresses in the message itself. If the message is fake, they lead to the people who sent it.
- **Do** use contact details you already have: the number on your card, a bill, your address book, or a website you type in yourself.
- **Take your time.** A genuine organization will still be there tomorrow.
- **Ask someone you trust**, such as a family member, a friend or your bank branch.

This works for news too. If a post says something surprising, look for the same news from an established source you already know.

### Example
Joseph sees a post shared by a friend: "The pension office is closing all local branches next week! Call this number to keep your payments." The post looks official.

Joseph doesn't call the number in the post. He types the government's pension website into his browser himself. There's no announcement of closures. He calls his local office using the number on an old letter. The post was false, and the number in it led to scammers.

### Try it
```sequence
prompt: Put Joseph's checking steps in a safe order.
explain: Pause first, don't use the contact details in the message, use a source you already trust, and only then decide.
- Pause: don't act right away | Taking a moment stops you acting under pressure.
- Don't use the number or link in the post | They may lead to the people who made it.
- Type the official website yourself, or use a number from an old letter | That's an independent route.
- Decide based on what the trusted source says | Now you have real information.
```

### Check
```choice
prompt: A text says it's from your bank and gives a number to call. Which number should you call to check?
- The number in the text | If the text is fake, that number goes to the scammers.
* The number on the back of your bank card | Yes. That's a number you already trust.
- Any number that looks official | Looks can be copied. Use a number you already have.
```

### Remember
- Confirm through **a route the message didn't give you**.
- Use the number **on your card** or a website you **type yourself**.
- **Take your time.** Real organizations can wait.

## Practice: Real, or not sure?
{"id": "senior-m2-p", "minutes": 5}

```inspect
prompt: Read these three messages. Flag any that you should check independently before doing anything.
view: list
flag_label: Check first
- An email from your pharmacy: "Your prescription is ready for pickup." It doesn't ask for anything. | ok | It asks for nothing. If you're unsure, check when you visit or call the pharmacy on the number you know.
- A text: "Your parcel is held. Pay a 2-dollar fee at this link within 1 hour." | flag | A small fee, a link and a time limit are common scam signs. Check with the delivery company directly.
- An email: "Your tax refund is waiting. Enter your banking details to receive it." | flag | Asking for banking details through a link is a warning sign. Check through the official website you type yourself.
- A letter from your bank, posted to you, listing your monthly statement | ok | A regular statement you expected, asking for nothing. Still, check anything unusual on it.
```

```choice
prompt: What's the safest way to check the parcel text?
* Go to the delivery company's website yourself, or call them on a number you already have | Yes. Use an independent route, not the link in the text.
- Tap the link to see if it looks real | The link may lead to a fake site that steals your details.
- Reply to the text and ask if it's real | Replies go to whoever sent it.
```
