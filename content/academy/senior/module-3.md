---
{"id": "senior-m3", "number": 3, "title": "Fraud and impersonation", "objective": "Spot urgency, secrecy and unusual payment or information requests, and use stop and verify."}
---
## Lesson: The warning signs
{"id": "senior-m3-l1", "minutes": 10, "objectives": ["Recognize the common signs of a scam message or call"], "evidence": ["unesco-ai-ethics", "what-is-ai"]}

### Learn
Scammers use the same tricks again and again. AI just makes their messages more convincing. AI can now **copy someone's voice** from a short recording, and make fake videos. So a familiar voice is no longer proof of who's calling.

Watch for these warning signs:

- **Hurry**: "Act now!", "Within the hour", "Before it's too late."
- **Secrecy**: "Don't tell your family", "Keep this between us."
- **Unusual payment**: gift cards, cryptocurrency, wire transfers, cash handed to a courier.
- **Codes and passwords**: "Read me the code we just sent you."
- **Fear or excitement**: an arrest, a closed account, a prize you didn't enter.

One warning sign is enough reason to **stop**.

### Example
Late one evening, Rosa's phone rings. It sounds exactly like her grandson, Leo. He's crying: he's been in a car accident, he needs money for a lawyer, and "please don't tell Mum". A man then comes on the line and says to buy gift cards and read him the numbers.

Rosa notices the hurry, the secrecy and the gift cards. She says she'll call back, hangs up, and calls Leo on his usual number. He's at home, perfectly fine. The voice had been copied by AI.

### Try it
```inspect
prompt: Read the message. Flag every warning sign.
view: list
flag_label: Warning sign
- "Grandma, it's me. I'm in trouble." | flag | A message with no name, claiming to be family, is a common opening. Check who it really is.
- "I lost my phone, so I'm using a friend's." | flag | An excuse for a new number. That's why you can't check it the usual way.
- "Please don't tell Mum and Dad." | flag | Secrecy keeps you from checking with others.
- "I need 900 dollars in gift cards today." | flag | Gift cards and hurry are strong warning signs. Real emergencies don't need gift cards.
- "Love you lots." | ok | Ordinary words, but don't let them hide the warning signs.
```

### Check
```choice
prompt: A caller sounds exactly like your grandson and asks for money urgently. Is the familiar voice proof that it's him?
- Yes: I'd know his voice anywhere | AI can now copy a voice from a short recording.
* No: hang up and call him back on the number you know | Yes. Check through a number you already have.
- Yes, if he sounds upset | Being upset doesn't prove who's calling. Scammers use emotion on purpose.
```

### Remember
- Warning signs: **hurry, secrecy, unusual payment, codes, fear or excitement**.
- A familiar **voice** is no longer proof: AI can copy voices.
- **One** warning sign is enough to **stop**.

## Lesson: Stop and verify
{"id": "senior-m3-l2", "minutes": 10, "objectives": ["Use stop and verify during a call or message", "Know what to do if you've already shared something"], "evidence": ["unesco-ai-ethics"]}

### Learn
When you notice a warning sign, use **stop and verify**:

1. **Stop**: don't pay, share or click. It's always all right to say "I'll call you back."
2. **Hang up** or close the message.
3. **Verify** through a route you trust: the number on your card, the number you have for your family member, a website you type yourself.
4. **Talk to someone** you trust before any money moves.

Some families agree on a **family safe word** that only they know, to use in a real emergency.

If you've **already shared** something or sent money: call your bank straight away using the number on your card, then report it to the police or your national fraud reporting service. It's never your fault, and acting quickly helps.

### Example
Joseph gets a call: "This is your bank's fraud department. Your account has been hacked. To protect your money, move it to a safe account. I'll give you the details." The caller knows Joseph's name and his bank.

Joseph remembers: banks don't ask you to move money to "safe accounts". He says, "I'll call my bank myself," and hangs up. He waits a few minutes, in case the line is still connected, then calls the number on his card. The bank confirms nothing is wrong, and that it was a common scam.

### Try it
```scenario
title: The bank call
view: call

# n1
say: Caller | Hello, this is the fraud team at your bank. We've seen suspicious activity on your account. I need to confirm your identity. Can you read me the code we just sent to your phone?
question: What do you do?
- unsafe | Read out the code | That code may let the caller into your account. Your bank won't ask you to read it out. | n2
- best | Say "I'll call my bank myself," and hang up | Yes. Stop, then verify through a number you trust. | n3
- ok | Ask the caller for their name and staff number | Scammers can invent any name or number. Hanging up and calling your bank is safer. | n4

# n2
end: bad
outcome: Minutes later, money starts leaving the account. The real bank helps freeze it, but some is hard to recover.
debrief: Never read out a code sent to your phone. Hang up and call your bank on the number you trust.

# n3
end: good
outcome: You call the number on your card. The bank says there's no problem, and thanks you for checking.
debrief: Stop and verify. You stayed in control, and your money stayed safe.

# n4
say: Caller | My name is Daniel, staff number 4471. Now, the code please, quickly, before the hackers take your money.
question: Now what?
- best | Hang up and call the number on my card | Yes. A name and number prove nothing. The pressure is a warning sign. | n3
- unsafe | Read out the code, since he gave his details | Anyone can make up details. | n2
```

### Check
```choice
prompt: You realize you've already given a caller your card details. What should you do first?
* Call your bank right away using the number on your card | Yes. Acting quickly helps the bank protect your account.
- Wait to see if anything happens | Waiting gives scammers more time.
- Feel embarrassed and tell no one | It's never your fault. Telling your bank quickly helps.
```

### Remember
- **Stop, hang up, verify, talk to someone you trust.**
- Banks don't ask you to **move money** to a "safe account" or **read out codes**.
- If you've shared something, call your bank **straight away**.

## Practice: Scam spotter
{"id": "senior-m3-p", "minutes": 5}

```sort
prompt: Warning sign, or normal?
categories: warning = Warning sign | normal = Normal
- "Pay with gift cards and read me the numbers." -> warning | Genuine organizations don't ask for gift cards.
- Your pharmacy calls to say your prescription is ready, and asks for nothing -> normal | It asks for nothing, so there's no risk.
- "Don't tell anyone about this call." -> warning | Secrecy stops you from checking.
- "You've won a prize! Just pay the delivery fee." -> warning | Prizes you didn't enter, with a fee, are a classic trick.
- Your bank's printed letter, arriving by post as usual -> normal | Expected, and it doesn't ask for anything urgent.
- "Move your money to a safe account today." -> warning | Banks don't ask this.
```

```choice
prompt: What could a family agree on, to help in a real emergency?
* A family safe word that only they know | Yes. A caller who can't say it may not be who they claim.
- Always sending money first and checking later | Checking first protects everyone.
- Never answering the phone | That's not practical. A safe word and stop-and-verify work better.
```
