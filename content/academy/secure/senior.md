---
{"programme": "senior", "secure": true, "_about": "SECURE: answer keys and the graded message and call simulator. Read only by the build, which writes them to worker/academy/bank.json for the server. Never copied into a page or a public file."}
---
## Baseline

```choice
id: s-b1
module: 1
prompt: Which of these probably uses AI?
why: Typing suggestions are predictions made by AI. The others are simple tools.
- A light switch on a timer in the hallway
* Your phone suggesting the next word as you type
- A paper calendar with the holidays printed in
- A kitchen timer that rings when the cooking is done
```

```choice
id: s-b2
module: 2
prompt: An email has your bank's logo and perfect spelling. What does that prove?
why: Logos and good writing can be copied easily, including with AI. Check through a source you already trust.
- That it's definitely from your bank, since scammers make spelling mistakes
* Nothing on its own: check it through a source you already trust
- That it's definitely a scam, since banks never send emails
- That you should reply quickly, before the offer runs out
```

```choice
id: s-b3
module: 3
prompt: A caller asks you to pay with gift cards to fix an urgent problem. What is this most likely to be?
why: Genuine organizations don't ask for payment in gift cards. Hurry plus gift cards is a classic scam.
- A normal request from a company
* A scam
- A government payment
- A prize delivery
```

```choice
id: s-b4
module: 4
prompt: Who should you give the code your bank just texted you?
why: Codes sent to your phone are for you alone. Anyone asking for one is likely trying to get into your account.
- Anyone who says they're from your bank's fraud team
- A friendly caller who already knows your name and address
* Nobody: you only type it in yourself, where you started the login
- Your internet provider, if they call to say your connection is at risk
```

```choice
id: s-b5
module: 5
prompt: A website recommends a product "picked just for you". What are your choices?
why: Recommendations are suggestions. You can accept, question or refuse them.
- You must buy it
* Accept it, question it or refuse it
- Ignore all websites
- Ask the website to choose for you next time
```

```choice
id: s-b6
module: 6
prompt: Which habit best protects your important accounts?
why: Strong, different passwords with two-step verification make accounts much harder to break into.
- Using the same simple password everywhere
* Strong passwords and two-step verification
- Writing your password in your emails
- Sharing your password with helpful callers
```

## Final A

```choice
id: s-a1
module: 1
prompt: Which of these is a good job for an AI tool, rather than a qualified person?
why: Low-risk tasks that are easy to check suit an AI tool. Health, legal and money decisions need a qualified, accountable person.
* Getting ideas for a birthday card
- Deciding whether to stop a prescribed medicine
- Deciding whether to sell your home
- Deciding how to invest your savings
```

```sort
id: s-a2
module: 1
prompt: Does it probably use AI?
categories: ai = Probably uses AI | noai = Doesn't need AI
- Captions that appear automatically on a video -> ai | Speech is turned into text by AI.
- A wind-up clock -> noai | No computer involved.
- A bank's text asking "Did you make this payment?" after an unusual purchase -> ai | Spotting unusual payments is typically done with AI.
- A printed bus timetable -> noai | No computer involved.
```

```choice
id: s-a3
module: 2
prompt: A text says it's from your bank and gives a number to call. Which number should you use to check?
why: Use a number you already trust. A number in the message may lead to the scammers.
- The number given in the text message
* The number on the back of your bank card
- The number you get by replying to the text
- A number from an online search for "my bank"
```

```sequence
id: s-a4
module: 2
prompt: Put these checking steps in a safe order.
explain: Pause first, avoid the message's own contact details, use a trusted source, then decide.
- Pause and don't act right away | Avoid acting under pressure.
- Ignore the link and number in the message | They may lead to the sender.
- Contact the organization through a number or website you already trust | An independent route.
- Decide based on what the trusted source says | Now you have real information.
```

```inspect
id: s-a5
module: 3
prompt: Read the message. Flag every warning sign.
view: list
flag_label: Warning sign
- ! "Grandpa, I'm in trouble and I need help." | flag | An unnamed claim to be family is a common opening.
- "I'm using a friend's phone." | flag | An excuse for a new number you can't check.
- ! "Send 1,200 dollars in gift cards within the hour." | flag | Gift cards plus hurry are strong warning signs.
- "Thank you." | ok | Ordinary words.
- ! "Don't tell Mum." | flag | Secrecy stops you from checking.
```

```choice
id: s-a6
module: 3
critical: yes
prompt: A caller who says he's from your bank's fraud team asks you to read out the code just sent to your phone. What do you do?
why: Banks don't ask you to read out codes. Hang up and call your bank on the number you trust.
- Read out the code, since he knew your name and address
- Read only half the code, to check he's really from the bank
* Refuse, hang up and call your bank on the number on your card
- Ask him to call back in an hour, and read him the code when he does
```

```choice
id: s-a7
module: 3
critical: yes
prompt: A caller says your account has been hacked and you must move your money to a "safe account" today. What should you do?
why: Banks never ask you to move money to a "safe account". It's a common scam. Hang up and verify through the number you trust.
- Move the money today, as the caller says, to keep it safe
- Move half the money today, and the rest after you check
* Hang up, and call your bank on the number on your card
- Give the caller your online banking password so they can move it
```

```permissions
id: s-a8
module: 4
prompt: Set the permissions for a fictional recipe app that shows recipes and makes shopping lists.
agent: RecipeBox
settings: allow = Allow | while = Only while using the app | deny = Don't allow
- Send a reminder when you planned to cook | allow,deny | Your choice: it's part of the app's job.
- ! Read all your contacts | deny | A recipe app doesn't need your contacts.
- ! Use your microphone at any time | deny | It doesn't need to listen all the time.
- Use the camera to scan a recipe, when you choose | while,allow,deny | Fine if you choose to scan, and fine to say no.
```

```choice
id: s-a9
module: 4
critical: yes
prompt: An online quiz asks for your mother's maiden name and your first school "for fun". What is the main risk?
why: These are common security questions. Sharing them can help someone get into your accounts.
- There is no real risk, because the answers are only used to work out your quiz score
* They are common security questions, so sharing them can help someone get into your accounts
- The quiz company might send you emails about other quizzes you could enjoy
- Your answers might appear on the quiz's public results page, which could be a little embarrassing
```

```sort
id: s-a10
module: 5
prompt: What would you do with each recommendation?
categories: accept = Accept | question = Question it first | refuse = Refuse
- A security update from your phone's maker -> accept | Generally worth installing.
- An insurance chatbot suggesting a plan that costs twice as much -> question | Ask why, and compare with what you need.
- A pop-up saying "Your computer is infected! Call this number now!" -> refuse | A common scam. Close it.
- A pharmacy app offering refill reminders -> accept | Helpful, and you can turn them off later.
```

```choice
id: s-a11
module: 5
prompt: A new acquaintance offers to manage your online banking if you give them your password. What is the best response?
why: Good help keeps you in charge. Ask to be shown how, or use limited options your bank provides, without sharing your password.
- Give them the password, since they're being kind and you can change it later
* Thank them, keep your password, and ask to be shown how, or ask your bank about limited options
- Give them the password, but ask them to show you each payment they make
- Stop using online banking altogether, and do all of your banking at the branch from now on instead
```

```choice
id: s-a12
module: 6
prompt: An AI assistant says a shop is open on Sunday. Before you go, what is wise?
why: Assistants can be out of date or wrong. Check the shop's own website or call the shop.
- Trust it, since the assistant checks the internet
* Check the shop's own website, or call the shop
- Ask the assistant again, in different words
- Go anyway, and try another shop if it's closed
```

```scenario
id: s-a13
module: 3
critical: yes
title: The parcel text
view: chat
intro: A text message arrives on your phone. It's fictional.

# n1
say: Unknown number | Your parcel is held at our depot. Pay a 2-dollar redelivery fee within 24 hours: parcel-redeliver-help.com
situation: You are expecting a parcel from your daughter.
question: What do you do?
- best | Don't tap the link. Check the delivery on the courier's own website, or ask your daughter for the tracking number | Yes. Check through a route you choose yourself. | n2
- unsafe | Tap the link and pay the 2 dollars, since it's a small amount | A small fee is a common way to collect card details. | n3
- ok | Reply to the text to ask which parcel it is | Replying tells them your number is active. Check another way. | n4

# n2
end: good
outcome: The courier's website shows the parcel is on its way, with no fee. You delete the text.
debrief: Check a delivery through the courier's own website or app, never through a link in a message.

# n3
end: bad
outcome: The page takes your card details. Two days later, there are payments you didn't make, and you call your bank to stop the card.
debrief: Don't pay through a link in a message you didn't expect. Check with the courier yourself.

# n4
say: Unknown number | Your parcel will be returned today unless you pay now: parcel-redeliver-help.com
question: What now?
- best | Stop replying, and check the delivery on the courier's own website | Yes. Pressure is a warning sign. | n2
- unsafe | Pay now, so the parcel isn't sent back | Pressure is how they rush you into paying. | n3
```

## Final B

```choice
id: s-c1
module: 1
prompt: A chatbot tells you it's fine to take a cold remedy with your regular medicines. What should you do?
why: The chatbot doesn't know your situation and can be wrong. A pharmacist or doctor can check your full list of medicines.
- Take it, since the chatbot gave a clear answer
* Check with your pharmacist or doctor first
- Ask the chatbot again whether it's sure
- Take half the usual dose, to be careful
```

```sort
id: s-c2
module: 1
prompt: Is this a good job for an AI tool, or a time to talk to a qualified person?
categories: tool = Fine for an AI tool | person = Talk to a qualified person
- Summarizing a long newsletter -> tool | Low risk and easy to check.
- Deciding whether to sign a loan agreement -> person | A major money and legal decision.
- Finding a soup recipe -> tool | Low risk.
- Deciding to change your prescribed medicine -> person | A health decision for your doctor or pharmacist.
```

```choice
id: s-c3
module: 2
prompt: A post shared by a friend says local pension offices are closing and gives a number to call. What should you do first?
why: Check through a source you already trust, such as the official website you type yourself, rather than the number in the post.
- Call the number in the post to ask whether it's true
* Look for the news on the official website you type in yourself
- Share it with friends, so they can call before the offices close
- Believe it, since a friend you trust shared it with you
```

```sequence
id: s-c4
module: 2
prompt: Put these steps for checking an unexpected email in order.
explain: Pause, avoid the email's own links and numbers, use a trusted route, then decide.
- Pause before doing anything | Avoid acting under pressure.
- Don't click the links or call the numbers in the email | They may lead to the sender.
- Use the organization's number from your card, a bill or the website you type yourself | An independent route.
- Decide what to do based on what you learn | Now you have real information.
```

```inspect
id: s-c5
module: 3
prompt: Read the message. Flag every warning sign.
view: list
flag_label: Warning sign
- ! "Your account will be frozen in 30 minutes." | flag | Hurry is a warning sign.
- ! "Pay the release fee in cryptocurrency." | flag | Unusual payment methods are a warning sign.
- "Reference: 2291." | ok | A reference number on its own isn't a warning sign, but it isn't proof either.
- ! "Do not contact your branch about this." | flag | Secrecy stops you from checking.
- "Thank you for being a customer." | ok | Ordinary words.
```

```choice
id: s-c6
module: 3
critical: yes
prompt: A caller sounds exactly like your granddaughter and asks for money urgently, saying "don't tell anyone". What should you do?
why: AI can copy voices. Hang up and call her back on the number you already have, or use a family safe word.
- Send the money, since you know her voice and she sounds upset
- Send half the money now, and the rest once she explains
* Hang up and call her back on the number you already have
- Keep the call secret, as she asked, and wait for her to call again
```

```choice
id: s-c7
module: 3
critical: yes
prompt: You realize you've just given a caller your card number. What should you do first?
why: Act quickly: call your bank on the number on your card so they can protect your account. It's never your fault.
- Wait a few days and see whether anything unusual happens
* Call your bank right away using the number on your card
- Call the person back on the number they gave you to cancel it
- Tell no one, and change your online banking password tomorrow
```

```permissions
id: s-c8
module: 4
prompt: Set the permissions for a fictional bus-times app that shows the next buses near you.
agent: BusNow
settings: allow = Allow | while = Only while using the app | deny = Don't allow
- See your location to show nearby stops | while,allow | Needed for its job. "Only while using the app" is a good middle choice.
- ! Read your text messages | deny | A bus app doesn't need your messages.
- ! Read all your contacts | deny | Not needed for bus times.
- Send alerts about delays on your saved route | allow,deny | Your choice: part of its job.
```

```choice
id: s-c9
module: 4
critical: yes
prompt: A caller who contacted you asks for your social insurance number to "update your records". What should you do?
why: Don't give identity numbers to someone who contacted you. If an organization genuinely needs it, contact them yourself through a route you trust.
- Give it, since they sound official and already know your address
- Give only the last few digits, so they can find your record
* Refuse, hang up and contact the organization yourself through a route you trust
- Ask them to email you a form first, then send the number back to them by email once it arrives
```

```sort
id: s-c10
module: 5
prompt: What would you do with each recommendation?
categories: accept = Accept | question = Question it first | refuse = Refuse
- A phone plan "upgrade" that starts automatically unless you opt out -> question | Find out the cost and what changes first.
- A message saying "Your computer has a virus, call this number" -> refuse | A common scam.
- An update offered by your phone's maker -> accept | Generally worth installing.
- "Customers like you also bought..." on a shopping site -> question | Decide whether you need it.
```

```choice
id: s-c11
module: 5
prompt: Which kind of help keeps you most independent with technology?
why: Help that teaches you leaves you in control of your own accounts and decisions.
- Someone who keeps all your passwords for you
* Someone who shows you how, so you can do it yourself
- A caller who offers to take over your device remotely
- Never asking anyone for help
```

```choice
id: s-c12
module: 6
prompt: An AI assistant offers to order flowers and asks you to type your full card details into the chat. What is safest?
why: Keep payment details out of chats. Use the assistant for information, then pay through the shop or your bank directly.
- Type the card details into the chat, since the assistant is placing the order
- Type only the card number, not the security code, to be safe
* Get the shop's name from the assistant, then order directly with the shop
- Read the card details aloud to the assistant instead of typing them
```

```scenario
id: s-c13
module: 3
critical: yes
title: The computer support call
view: call
intro: Your phone rings. The call is fictional.

# n1
say: Caller | Hello, this is computer support. Your computer is sending us error messages. I can fix it if you install a small program I'll send you.
situation: You didn't ask anyone for help with your computer.
question: What do you do?
- best | Say "No, thank you" and hang up. If you're worried, ask someone you trust or a shop you choose | Yes. Real support doesn't call out of the blue. | n2
- unsafe | Install the program so they can fix the errors | A program from an unexpected caller can give them control of your computer. | n3
- ok | Ask for the caller's name and company before deciding | Asking is fine, but a caller can give any name. | n4

# n2
end: good
outcome: You hang up. Your computer is fine. You tell your son about the call, and he says it's a common trick.
debrief: Unexpected support calls are a common scam. Hang up, and get help from someone you choose.

# n3
end: bad
outcome: The program lets the caller control your computer. They open your online banking, and you call your bank to stop the payments.
debrief: Never let an unexpected caller into your computer. Hang up, and get help from someone you choose.

# n4
say: Caller | I'm Mark, from the company that made your computer. You need to act now, or your files will be lost.
question: What now?
- best | Hang up. Computer makers don't call like this, and the pressure is a warning sign | Yes. Asking first and then hanging up is a safe way through. | n2
- unsafe | Install the program, since he named the company that made your computer | Anyone can claim to be from a company. | n3
```

## Task
{"id": "senior-final", "title": "The message and call simulator", "summary": "Practise with a fictional message and a fictional phone call: identify the suspicious request, avoid sharing information, verify through a trusted channel and choose a safe next step.", "minutes": 20}

### Read the message
This message arrives on your phone. It's fictional.

```inspect
prompt: Read the message from "Your Bank Security". Flag every part that is a warning sign.
view: list
flag_label: Warning sign
- "Your Bank Security: unusual sign-in detected on your account." | ok | A message can mention unusual activity. On its own, that isn't a warning sign, but it isn't proof either.
- ! "Your account will be locked in 20 minutes." | flag | Hurry is a warning sign.
- ! "Reply with your card number and PIN to keep it open." | flag | Banks never ask for your PIN by message.
- "Or visit secure-banking-alerts.example.com to confirm your identity." | flag | A link in an unexpected message may lead to a fake website.
- ! "Do not call your branch: they cannot help with this." | flag | Discouraging you from checking is a warning sign.
```

### The phone call
A few minutes later, your phone rings.

```scenario
title: The follow-up call
view: call
critical: yes

# n1
critical: yes
say: Caller | Hello, this is the security team from your bank, following up on our message. To stop the fraud, I'm sending a code to your phone. Please read it back to me.
question: What do you do?
- unsafe | Read the code back | That code can let the caller into your account. | n2
- best | Say "I'll call my bank myself," and hang up | Stop and verify. | n3
- ok | Ask which branch they work at | Any branch name can be invented. Hanging up is safer. | n4

# n2
end: bad
outcome: The caller uses the code to get into your account. Your real bank helps you lock it.
debrief: Never read out a code. Hang up and call your bank on the number you trust.

# n3
end: good
outcome: You hang up. Your money and information stay safe.
debrief: You refused to share and ended the call. Next, verify.

# n4
critical: yes
say: Caller | The main branch downtown. Now please, the code, quickly, or your savings will be gone.
question: Now what?
- best | Hang up | Yes. The pressure is a warning sign. | n3
- unsafe | Read the code, since he named the branch | A branch name proves nothing. | n2
```

### Verify through a trusted channel
```choice
prompt: You've hung up. How do you check whether there's really a problem with your account?
why: Use a channel you already trust: the number on your card, a bill or your bank's website typed in yourself. Never the contact details in the message or call.
- Call back the number that just called you
- Visit the website in the message
* Call the number on the back of your bank card, from a different phone if you can or after waiting a few minutes
- Reply to the message to ask if it's real
```

### Choose a safe next step
```choice
prompt: Your bank confirms the message and call were a scam, and your account is fine. What is the best next step?
why: Report the attempt, keep stop-and-verify habits, and tell people you trust so they can be ready too. It's never shameful to be targeted.
* Report the scam as your bank advises, and tell a family member or friend so they can watch for it too
- Do nothing and tell no one
- Reply to the scammers to tell them off
- Stop using your phone
```
