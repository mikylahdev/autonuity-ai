---
{"id": "senior-m6", "number": 6, "title": "Safe daily use", "objective": "Use an assistant safely, and make a personal safe-use checklist."}
---
## Lesson: Practising with an assistant
{"id": "senior-m6-l1", "minutes": 10, "objectives": ["Use an AI assistant for everyday tasks safely", "Refuse when an assistant asks for private information"], "evidence": ["what-is-ai", "unesco-ai-ethics"]}

### Learn
AI assistants can help with everyday tasks: writing a card, planning a trip, explaining a word, summarizing a letter.

To use one safely:

- **Ask clearly**, and say what you want: "Write a short birthday message for my sister."
- **Don't share private details** it doesn't need, such as card numbers, passwords or identity numbers.
- **Check important answers**, such as bus times, opening hours or anything about health or money, with the official source.
- **You can always close it.** An assistant should never pressure you.

### Example
Wen uses a fictional assistant called **HelpMate**. She asks it to write a birthday message for her sister: lovely. She asks when the number 12 bus leaves on Sunday: HelpMate says every 20 minutes. Wen checks the transit company's website: on Sundays, it's every 40 minutes. Good thing she checked.

### Try it
```scenario
title: HelpMate and the birthday cake
view: chat

# n1
say: You | Can you help me order a birthday cake for Saturday?
say: HelpMate | Of course! I found three bakeries near you. To order, please type your full card number, expiry date and security code here.
question: What do you do?
- unsafe | Type your card details into the chat | A chat assistant doesn't need your card details typed into a conversation. They could be stored or seen by others. | n2
- best | Ask for the bakeries' names, and order directly with the bakery | Yes. Use the assistant for information, then order through the bakery itself. | n3
- unsafe | Type only the card number, not the security code | Any card details in a chat are a risk. Order directly with the bakery. | n2

# n2
end: bad
outcome: Your card details are now saved in the chat history. You call your bank to protect your card.
debrief: Keep payment details out of chats. Pay through the official shop or your bank.

# n3
end: good
outcome: HelpMate gives you three bakery names. You call the one you like on its number from the official website and order the cake.
debrief: The assistant helped you find information, and you stayed in control of the payment.
```

### Check
```choice
prompt: An assistant tells you a shop's opening hours. Before you travel there, what's wise?
* Check the hours on the shop's own website or by phoning the shop | Yes. Assistants can be out of date or wrong.
- Trust the assistant: it's a computer | Computers can be wrong or out of date.
- Ask the assistant if it's sure | It may say yes and still be wrong.
```

### Remember
- Use assistants for **help and information**, and **check** what matters.
- Keep **card details and passwords** out of chats.
- You can **always close** it.

## Lesson: Your safe-use checklist
{"id": "senior-m6-l2", "minutes": 10, "objectives": ["Choose everyday habits that keep you safe with technology"], "evidence": ["unesco-ai-ethics"]}

### Learn
A few habits do most of the work:

1. **Pause** before acting on any message that hurries you.
2. **Verify** through a number or website you already trust.
3. **Keep codes, PINs and passwords private.**
4. Use **strong passwords**, a different one for important accounts, and turn on **two-step verification** where you can.
5. Keep your phone and computer **updated**.
6. **Allow apps only what they need.**
7. **Talk to someone you trust** when unsure, and know who to call if something goes wrong: your bank's number from your card, and a family member or friend.

### Example
After the programme, Joseph writes a small card for his fridge: "Pause. Verify. Never share codes. Call the number on my card. Call my daughter." He keeps a copy in his wallet too.

Two weeks later, a text says his parcel is held for a fee. He looks at his card, pauses, and checks with the delivery company directly. There was no parcel.

### Try it
```sort
prompt: Is this a safe habit or a risky habit?
categories: safe = Safe habit | risky = Risky habit
- Using the same simple password for every account -> risky | If one account is broken into, all of them are at risk.
- Turning on two-step verification for your email and bank -> safe | It adds a second lock that's much harder to break.
- Installing updates from your phone's maker -> safe | Updates often fix security problems.
- Clicking links in texts to "check your parcel" -> risky | Links in unexpected texts can lead to fake websites.
- Keeping your bank's number from your card somewhere handy -> safe | Then you can always verify through a number you trust.
- Telling a caller the code sent to your phone -> risky | Codes are for you alone.
```

### Check
```choice
prompt: Which habit would have protected Rosa from the fake call from her "grandson"?
* Pausing, hanging up and calling him back on the number she knows | Yes. Stop and verify through a trusted number.
- Answering every call quickly | Speed helps scammers.
- Keeping the call a secret | Secrecy is what scammers want.
```

### Remember
- **Pause. Verify. Keep codes private.**
- **Strong passwords, two-step verification, updates.**
- Know **who to call**.

## Practice: Make your checklist
{"id": "senior-m6-p", "minutes": 5}

```checklist
prompt: Make your personal safe-use checklist. Choose the habits you'll keep, then print or write them on a card for your fridge or wallet.
* I pause before acting on any message that hurries me.
* I verify through a number or website I already trust.
* I never share codes, PINs or passwords with someone who contacts me.
* I use strong passwords and two-step verification for important accounts.
* I keep my phone and computer updated.
* I allow apps only what they need.
* I talk to someone I trust when I'm unsure.
```

```choice
prompt: Who should be on your "who to call" list if something seems wrong with your bank account?
* Your bank, using the number on your card, and a person you trust | Yes. Your bank can act quickly, and a trusted person can support you.
- The number in the message that worried you | That number may belong to the scammer.
- Nobody: it's probably fine | Calling quickly helps if something is wrong.
```
