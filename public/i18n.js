/* Kiraya — Hindi language.
 * Screens are written in English; when Hindi is chosen, every text on screen is swapped for its Hindi
 * version as it appears (buttons, labels, messages, statuses). Names, amounts and what people typed stay as they are. */
'use strict';
const KIRAYA_HI = {
  // ---- navigation & common ----
  'Home': 'होम', 'Tenants': 'किरायेदार', 'Bills': 'बिल', 'Payments': 'भुगतान', 'Repairs': 'मरम्मत', 'More': 'और', 'Visitors': 'मेहमान', 'Community': 'समुदाय',
  'Account': 'खाता', 'Gate': 'गेट', 'Kiraya': 'किराया', 'Loading…': 'लोड हो रहा है…', 'Loading profile…': 'प्रोफ़ाइल लोड हो रही है…',
  'Add': 'जोड़ें', 'Edit': 'बदलें', 'Delete': 'हटाएँ', 'Save': 'सेव करें', 'Saved': 'सेव हो गया', 'Cancel': 'रद्द करें', 'Close': 'बंद करें', 'Done': 'हो गया', 'OK': 'ठीक है',
  'Yes': 'हाँ', 'Send': 'भेजें', 'Submit': 'जमा करें', 'Share': 'शेयर करें', 'Copy': 'कॉपी करें', 'Copied': 'कॉपी हो गया', 'Call': 'कॉल करें', 'Retry': 'फिर कोशिश करें',
  'Remove': 'हटाएँ', 'Confirm': 'पक्का करें', 'Reject': 'मना करें', 'Approve': 'मंज़ूर करें', 'Open': 'खोलें', 'Upload': 'अपलोड करें', 'Uploading…': 'अपलोड हो रहा है…',
  'Check': 'जाँचें', 'Details': 'विवरण', 'History': 'इतिहास', 'Status': 'स्थिति', 'Search': 'खोजें', 'All': 'सभी', 'New': 'नया', 'Other': 'अन्य', 'Total': 'कुल',
  'Today': 'आज', 'This month': 'इस महीने', 'Date': 'तारीख़', 'Time': 'समय', 'From': 'से', 'To': 'तक', 'Till': 'तक', 'When': 'कब', 'Where': 'कहाँ', 'Who': 'कौन', 'What': 'क्या',
  'Name': 'नाम', 'Full name': 'पूरा नाम', 'Your name': 'आपका नाम', 'Mobile': 'मोबाइल', 'Mobile number': 'मोबाइल नंबर', 'Phone': 'फ़ोन', 'Other phone': 'दूसरा फ़ोन', 'Email': 'ईमेल',
  'Address': 'पता', 'Full address': 'पूरा पता', 'Note': 'नोट', 'Notes': 'नोट्स', 'Note (optional)': 'नोट (ज़रूरी नहीं)', 'Photo': 'फ़ोटो', 'Photo (optional)': 'फ़ोटो (ज़रूरी नहीं)', 'Photos': 'फ़ोटो',
  'Amount ₹': 'रकम ₹', 'Category': 'श्रेणी', 'Description': 'विवरण', 'Type': 'प्रकार', 'Title': 'शीर्षक', 'Write': 'लिखें', 'Post': 'पोस्ट करें', 'Settings': 'सेटिंग्स',
  'Settings saved': 'सेटिंग्स सेव हो गईं', 'Log in': 'लॉग इन', 'Log out': 'लॉग आउट', 'Password or PIN': 'पासवर्ड या पिन', 'Change PIN': 'पिन बदलें', 'Change password': 'पासवर्ड बदलें',
  'Change password / PIN': 'पासवर्ड / पिन बदलें', 'Changed': 'बदल गया', 'Back online': 'इंटरनेट वापस आ गया', 'Choose…': 'चुनें…', 'Choose an option': 'एक विकल्प चुनें', 'See all': 'सब देखें',
  'Nothing here': 'यहाँ कुछ नहीं है', 'Nothing yet': 'अभी कुछ नहीं', 'Nobody yet': 'अभी कोई नहीं', 'No data': 'कोई जानकारी नहीं', 'Show past': 'पुराने दिखाएँ', 'Current only': 'केवल अभी के',
  'Owners and tenants log in here': 'मकान मालिक और किरायेदार यहाँ लॉग इन करें', 'Tenant? Ask your owner for your 4-digit PIN.': 'किरायेदार हैं? अपना 4 अंकों का पिन मकान मालिक से लें।',
  'Welcome to Kiraya': 'किराया में आपका स्वागत है', 'Set up Kiraya': 'किराया शुरू करें', 'Create account': 'खाता बनाएँ', 'Create the owner account. Tenants get their own logins later.': 'मालिक का खाता बनाएँ। किरायेदारों को बाद में अलग लॉग इन मिलेगा।',
  'Your mobile number (login)': 'आपका मोबाइल नंबर (लॉग इन)', 'Password (min 6 characters)': 'पासवर्ड (कम से कम 6 अक्षर)', 'UPI ID to receive rent': 'किराया लेने की UPI ID',
  'Tenants pay to this. You can change it later in Settings.': 'किरायेदार इसी पर भुगतान करेंगे। बाद में सेटिंग्स में बदल सकते हैं।', 'Name on UPI account': 'UPI खाते पर नाम', 'Business / building name': 'व्यवसाय / बिल्डिंग का नाम',

  // ---- statuses ----
  'paid': 'चुका दिया', 'due': 'बाकी', 'overdue': 'देरी', 'partial': 'आंशिक', 'pending': 'बाकी', 'confirmed': 'पक्का', 'rejected': 'नामंज़ूर', 'open': 'खुला', 'in progress': 'काम चालू',
  'resolved': 'ठीक हो गया', 'closed': 'बंद', 'urgent': 'तुरंत', 'high': 'ज़रूरी', 'normal': 'सामान्य', 'low': 'कम', 'verified': 'सत्यापित', 'connected': 'जुड़ा है', 'not connected': 'नहीं जुड़ा',
  'waiting for OK': 'मंज़ूरी का इंतज़ार', 'inside': 'अंदर', 'left': 'चले गए', 'denied': 'मना किया', 'at gate': 'गेट पर', 'collected': 'ले लिया', 'valid now': 'अभी मान्य', 'active': 'चालू',
  'expired': 'खत्म', 'used': 'इस्तेमाल हो गया', 'cancelled': 'रद्द', 'good': 'अच्छा', 'fair': 'ठीक-ठाक', 'poor': 'खराब', 'damaged': 'टूटा-फूटा', 'missing': 'गायब', 'new': 'नया',
  'vacant': 'खाली', 'Vacant': 'खाली', 'occupied': 'भरा हुआ', 'login': 'लॉग इन', 'deposit': 'जमानत', 'moved out': 'छोड़ दिया', 'hidden from tenants': 'किरायेदारों से छिपा', 'free': 'खाली',
  'approved': 'मंज़ूर', 'draft': 'कच्चा', 'Pending': 'बाकी', 'Confirmed': 'पक्का', 'Overdue': 'देरी', 'Paid': 'चुका दिया', 'Resolved': 'ठीक हो गया', 'Accepted': 'स्वीकार',

  // ---- tenant home, bills, payments ----
  'Amount due': 'देय रकम', 'Pay rent': 'किराया भरें', 'Opens Google Pay / PhonePe / Paytm. Or scan from another phone:': 'Google Pay / PhonePe / Paytm खुलेगा। या दूसरे फ़ोन से स्कैन करें:',
  "I've paid — tell owner": 'मैंने भुगतान कर दिया — मालिक को बताएँ', 'Tell owner you paid': 'मालिक को बताएँ कि आपने भुगतान किया', 'Amount paid ₹': 'भुगतान की रकम ₹',
  'UTR / UPI reference number': 'UTR / UPI रेफ़रेंस नंबर', '12-digit number': '12 अंकों का नंबर', 'Paid on': 'भुगतान की तारीख़', 'Sent — owner will confirm': 'भेज दिया — मालिक पक्का करेंगे',
  'Waiting for owner to confirm': 'मालिक के पक्का करने का इंतज़ार', 'Download bill': 'बिल डाउनलोड करें', 'My bills & receipts': 'मेरे बिल और रसीदें', 'Receipt': 'रसीद', 'No bills yet': 'अभी कोई बिल नहीं',
  'No payments yet': 'अभी कोई भुगतान नहीं', 'UPI ID copied': 'UPI ID कॉपी हो गई', 'Rent': 'किराया', 'Water': 'पानी', 'Maintenance': 'रखरखाव', 'Electricity': 'बिजली', 'Late fee': 'देरी शुल्क',
  'Security deposit': 'जमानत राशि', 'Deposit agreed': 'तय जमानत', 'Received': 'मिली', 'Still to collect': 'अभी बाकी', 'Refunded': 'लौटाई', 'Held now': 'अभी जमा',
  "I've paid the deposit": 'मैंने जमानत जमा कर दी', 'Tell owner you paid the deposit': 'मालिक को जमानत भुगतान बताएँ', 'Deposit amount paid ₹': 'जमानत भुगतान रकम ₹',
  'Complete your profile': 'अपनी प्रोफ़ाइल पूरी करें', 'Open my profile': 'मेरी प्रोफ़ाइल खोलें', 'My account': 'मेरा खाता', 'Rent & deposit': 'किराया और जमानत', 'Unit': 'यूनिट', 'Moved in': 'रहना शुरू',
  'Agreement': 'अनुबंध', 'Rent agreement': 'किराया अनुबंध', 'Inspection reports': 'जाँच रिपोर्ट', 'Furniture & fittings': 'फ़र्नीचर और फ़िटिंग', 'Owner': 'मालिक', 'Tenant': 'किरायेदार',
  'Kiraya app': 'किराया ऐप', 'Check for updates': 'अपडेट देखें', 'Checking…': 'देख रहे हैं…', 'The app checks for updates by itself once a day.': 'ऐप दिन में एक बार खुद अपडेट देखता है।',
  'Record payment': 'भुगतान दर्ज करें', 'Amount received ₹': 'मिली रकम ₹', 'Mode': 'तरीका', 'Cash': 'नकद', 'Bank transfer': 'बैंक ट्रांसफ़र', 'Cheque': 'चेक', 'Save payment': 'भुगतान सेव करें',
  'Payment saved': 'भुगतान सेव हो गया', 'Open receipt': 'रसीद खोलें', 'Payments to confirm': 'पक्का करने वाले भुगतान', 'To confirm': 'पक्का करना है', 'Receive deposit': 'जमानत लें',
  'Money is for': 'पैसा किसलिए', 'Rent & bills': 'किराया और बिल', 'UTR / cheque no. (optional)': 'UTR / चेक नंबर (ज़रूरी नहीं)', 'Adjusted from deposit': 'जमानत से काटा',
  'Billed': 'बिल हुआ', 'Still unpaid': 'अभी बाकी', 'Make bills': 'बिल बनाएँ', 'Make bills now': 'अभी बिल बनाएँ', 'Meter readings': 'मीटर रीडिंग', 'Enter readings': 'रीडिंग डालें',
  'Save all': 'सब सेव करें', 'Save bill': 'बिल सेव करें', 'Bill saved': 'बिल सेव हो गया', 'Bill PDF': 'बिल PDF', 'Previous reading': 'पिछली रीडिंग', 'Current reading': 'अभी की रीडिंग', 'Due date': 'आख़िरी तारीख़',
  'Total to collect': 'कुल वसूली बाकी', 'Total to collect (all tenants)': 'कुल वसूली बाकी (सभी किरायेदार)', 'Overdue': 'देरी', 'Nobody is overdue': 'किसी का बकाया देर से नहीं', 'Nobody is overdue 🎉': 'किसी का बकाया देर से नहीं 🎉',
  'Ledger': 'खाता बही', 'Profile': 'प्रोफ़ाइल', 'Inspections': 'जाँच', 'Collected': 'वसूला', 'Spent': 'खर्च', 'Net': 'शुद्ध',

  // ---- repairs ----
  'Repair requests': 'मरम्मत अनुरोध', 'Report a problem': 'समस्या बताएँ', 'What kind of problem?': 'किस तरह की समस्या?', 'Problem in short': 'समस्या संक्षेप में', 'How urgent?': 'कितना ज़रूरी?',
  'Low — whenever possible': 'कम — जब हो सके', 'Normal': 'सामान्य', 'High — this week': 'ज़रूरी — इसी हफ़्ते', 'Urgent — today (no water, no power, leak)': 'तुरंत — आज (पानी नहीं, बिजली नहीं, रिसाव)',
  'Where is it, since when, best time to visit…': 'कहाँ है, कब से है, आने का सही समय…', 'e.g. Bathroom tap leaking': 'जैसे: बाथरूम का नल टपक रहा है', 'Request sent': 'अनुरोध भेज दिया', 'Updates': 'अपडेट',
  'No updates yet': 'अभी कोई अपडेट नहीं', 'Working on it': 'काम चालू है', 'Mark fixed': 'ठीक हो गया', 'Reopen': 'फिर खोलें', 'Call tenant': 'किरायेदार को कॉल करें', 'No repair requests': 'कोई मरम्मत अनुरोध नहीं',
  'Open repair requests': 'खुले मरम्मत अनुरोध', 'No open requests': 'कोई खुला अनुरोध नहीं', 'Fixed': 'ठीक हुए', 'Raise a repair request': 'मरम्मत अनुरोध करें', 'Log a repair': 'मरम्मत दर्ज करें',
  'Plumbing / water': 'प्लंबिंग / पानी', 'Electrical': 'बिजली का काम', 'Appliance': 'उपकरण', 'Doors / windows / locks': 'दरवाज़े / खिड़की / ताले', 'Painting / walls': 'पेंट / दीवारें',
  'Cleaning / pests': 'सफ़ाई / कीड़े', 'Internet / TV': 'इंटरनेट / टीवी',

  // ---- visitors & gate ----
  'At the gate now': 'अभी गेट पर', 'Answer': 'जवाब दें', 'Make a gate pass': 'गेट पास बनाएँ', 'My passes': 'मेरे पास', 'Visitor history': 'मेहमानों का इतिहास', 'No visitors yet': 'अभी कोई मेहमान नहीं',
  'Pass type': 'पास का प्रकार', 'One visit (guest, delivery, cab)': 'एक बार (मेहमान, डिलीवरी, कैब)', 'Regular — maid, cook, milkman, driver, tutor': 'रोज़ाना — बाई, रसोइया, दूधवाला, ड्राइवर, ट्यूटर',
  'Visitor': 'मेहमान', 'People': 'लोग', 'Mobile (to send the pass)': 'मोबाइल (पास भेजने के लिए)', 'Company (for deliveries)': 'कंपनी (डिलीवरी के लिए)', 'When (one visit)': 'कब (एक बार)',
  'When (regular)': 'कब (रोज़ाना)', 'From time': 'समय से', 'To time': 'समय तक', 'Pass valid till': 'पास कब तक मान्य', 'Note for the guard (optional)': 'गार्ड के लिए नोट (ज़रूरी नहीं)', 'Make pass': 'पास बनाएँ',
  'Pass ready': 'पास तैयार', 'Send on WhatsApp': 'WhatsApp पर भेजें', 'Mon': 'सोम', 'Tue': 'मंगल', 'Wed': 'बुध', 'Thu': 'गुरु', 'Fri': 'शुक्र', 'Sat': 'शनि', 'Sun': 'रवि',
  'Pass or daily-help code': 'पास या रोज़ाना काम वाले का कोड', 'Enter the 6-digit code': '6 अंकों का कोड डालें', 'New entry': 'नई एंट्री', 'Delivery': 'डिलीवरी', 'Guest': 'मेहमान', 'Cab': 'कैब',
  'Service / maid': 'सर्विस / बाई', 'Going to': 'कहाँ जाना है', '— Choose flat / unit —': '— फ़्लैट / यूनिट चुनें —', 'Person': 'व्यक्ति', 'How many people': 'कितने लोग', 'Vehicle no.': 'गाड़ी नंबर',
  'Keep the parcel at the gate (delivery person doesn\'t go in)': 'पार्सल गेट पर रखें (डिलीवरी वाला अंदर नहीं जाएगा)', 'Tenant already said OK on the phone': 'किरायेदार ने फ़ोन पर हाँ कह दी', 'Save entry': 'एंट्री सेव करें',
  "Waiting for tenant's OK": 'किरायेदार की मंज़ूरी का इंतज़ार', 'Let in': 'अंदर जाने दें', 'Send back': 'वापस भेजें', 'Kept at the gate': 'गेट पर रखा', 'Inside now': 'अभी अंदर', 'Nobody inside': 'अंदर कोई नहीं',
  'Exit': 'बाहर', 'Log': 'रजिस्टर', '✓ Valid pass': '✓ सही पास', 'Vehicle no. (optional)': 'गाड़ी नंबर (ज़रूरी नहीं)', 'Find vehicle': 'गाड़ी खोजें', 'Open gate': 'गेट खोलें', 'Gate today': 'आज गेट पर',
  'Keep at gate': 'गेट पर रखें', 'Visitor log & passes': 'मेहमान रजिस्टर और पास', 'By day': 'दिन के हिसाब से', 'Passes': 'पास', 'No visitors': 'कोई मेहमान नहीं',

  // ---- community ----
  'Notice board': 'सूचना पट्ट', 'No notices yet': 'अभी कोई सूचना नहीं', 'Polls': 'वोटिंग', 'No polls yet': 'अभी कोई वोटिंग नहीं', 'Vote saved': 'वोट सेव हो गया', 'Close poll': 'वोटिंग बंद करें',
  'Community board': 'समुदाय बोर्ड', 'New post': 'नई पोस्ट', 'Replies': 'जवाब', 'No replies yet': 'अभी कोई जवाब नहीं', 'Hall & amenity booking': 'हॉल और सुविधा बुकिंग', 'Book': 'बुक करें',
  'My bookings': 'मेरी बुकिंग', 'No bookings': 'कोई बुकिंग नहीं', 'Nothing to book yet': 'अभी बुक करने को कुछ नहीं', 'Expected guests': 'कितने मेहमान', 'Purpose': 'मकसद', 'e.g. Birthday party': 'जैसे: जन्मदिन पार्टी',
  'Already booked on this day:': 'इस दिन पहले से बुक:', 'SOS': 'SOS', 'No SOS alerts': 'कोई SOS नहीं', 'Silence': 'आवाज़ बंद', "I'm going": 'मैं जा रहा हूँ', 'In danger to life, also call': 'जान को ख़तरा हो तो यह भी कॉल करें',
  'My daily help': 'मेरे घरेलू कामगार', 'Daily help': 'घरेलू कामगार', 'Add daily help': 'घरेलू कामगार जोड़ें', 'No daily help added': 'कोई घरेलू कामगार नहीं जोड़ा', 'Share code': 'कोड भेजें',
  'Same mobile = same person across flats': 'एक मोबाइल = हर फ़्लैट में एक ही व्यक्ति', 'Work': 'काम', 'Their gate code:': 'उनका गेट कोड:', 'Works for every flat they serve. Same code every day.': 'हर फ़्लैट के लिए यही कोड, रोज़ यही कोड।',
  'Remove from my flat': 'मेरे फ़्लैट से हटाएँ', 'New code': 'नया कोड', 'My parking': 'मेरी पार्किंग', 'Parking': 'पार्किंग', 'Vehicle number': 'गाड़ी नंबर',
  'Know someone looking for a place? Share these with them.': 'किसी को मकान चाहिए? उन्हें यह भेजें।', 'Call owner': 'मालिक को कॉल करें', 'Brochure PDF': 'ब्रोशर PDF', 'Share on WhatsApp': 'WhatsApp पर भेजें',

  // ---- profile ----
  'Personal details': 'निजी जानकारी', 'Personal': 'निजी', "Father's / husband's name": 'पिता / पति का नाम', 'Date of birth': 'जन्म तिथि', 'Gender': 'लिंग', 'Male': 'पुरुष', 'Female': 'महिला',
  'Permanent address': 'स्थायी पता', 'Permanent (home town) address': 'स्थायी (गाँव/शहर) पता', 'Occupation': 'पेशा', 'Work / college address': 'काम / कॉलेज का पता', 'People living': 'रहने वाले लोग',
  'Vehicle number(s)': 'गाड़ी नंबर', 'Emergency contact': 'आपातकालीन संपर्क', 'Family members': 'परिवार के सदस्य', 'Family members living here': 'यहाँ रहने वाले परिवार के सदस्य', 'Relation': 'रिश्ता',
  'Edit details': 'जानकारी बदलें', 'Profile PDF': 'प्रोफ़ाइल PDF', 'Add document': 'दस्तावेज़ जोड़ें', 'Document': 'दस्तावेज़', 'Document / reference number': 'दस्तावेज़ / रेफ़रेंस नंबर',
  'Front side (photo or PDF)': 'आगे का हिस्सा (फ़ोटो या PDF)', 'Back side (optional)': 'पीछे का हिस्सा (ज़रूरी नहीं)', 'Document uploaded': 'दस्तावेज़ अपलोड हो गया', 'Photo saved': 'फ़ोटो सेव हो गई',
  'Take a clear photo with all four corners visible, or choose a PDF.': 'साफ़ फ़ोटो लें जिसमें चारों कोने दिखें, या PDF चुनें।', 'Police verification': 'पुलिस सत्यापन', 'Verify': 'सत्यापित करें',
  'Not done': 'नहीं हुआ', 'Form submitted to police': 'पुलिस को फ़ॉर्म दिया', 'Verified by police': 'पुलिस ने सत्यापित किया',

  // ---- inspections, furniture, agreements ----
  'Accept report': 'रिपोर्ट स्वीकार करें', 'Accept inspection report': 'जाँच रिपोर्ट स्वीकार करें', 'I accept': 'मैं स्वीकार करता/करती हूँ', 'Remarks (optional)': 'टिप्पणी (ज़रूरी नहीं)', 'PDF report': 'PDF रिपोर्ट',
  'Meter reading': 'मीटर रीडिंग', 'Keys': 'चाबियाँ', 'Deductions': 'कटौती', 'Condition': 'हालत', 'Condition now': 'अभी की हालत', 'Quantity': 'मात्रा', 'Qty': 'संख्या', 'Item': 'सामान', 'Room': 'कमरा',
  'Nothing listed yet': 'अभी कुछ दर्ज नहीं', 'No rent agreement made in Kiraya yet': 'अभी कोई किराया अनुबंध नहीं बना', 'Inspection details': 'जाँच का विवरण', 'Keys handed over': 'दी गई चाबियाँ',

  // ---- forms common to owner/staff ----
  'Add tenant': 'किरायेदार जोड़ें', 'Monthly rent ₹': 'मासिक किराया ₹', 'Move-in date': 'आने की तारीख़', 'Move out': 'मकान खाली करें', 'Move-out date': 'खाली करने की तारीख़', 'Security deposit ₹': 'जमानत राशि ₹',
  'Water ₹ / month': 'पानी ₹ / महीना', 'Maintenance ₹ / month': 'रखरखाव ₹ / महीना', 'Rent increase %': 'किराया बढ़ोतरी %', 'Increase every (months)': 'कितने महीने बाद बढ़े', 'Due on day of month': 'महीने की किस तारीख़ को देय',
  'Current meter reading': 'अभी की मीटर रीडिंग', 'Agreement from': 'अनुबंध शुरू', 'Agreement till': 'अनुबंध तक', 'Expenses': 'खर्च', 'Add expense': 'खर्च जोड़ें', 'Reports': 'रिपोर्ट', 'Send reminders': 'याद दिलाएँ',
  'Staff & salaries': 'स्टाफ़ और वेतन', 'Pay salary': 'वेतन दें', 'Salary': 'वेतन', 'Salary paid': 'दिया गया वेतन', 'Buildings & units': 'बिल्डिंग और यूनिट', 'Vendors': 'कारीगर / वेंडर', 'Maintenance calendar': 'रखरखाव कैलेंडर',
  'Unit owners': 'यूनिट मालिक', 'Vacant units & photos': 'खाली यूनिट और फ़ोटो', 'Push notifications': 'फ़ोन सूचनाएँ', 'Google Drive backup': 'Google Drive बैकअप', 'Verification pending': 'सत्यापन बाकी',
  'Vacant units': 'खाली यूनिट', 'Security deposits to collect': 'वसूलनी बाकी जमानत', 'Agreements ending soon': 'जल्द खत्म होने वाले अनुबंध', 'Let\'s get started': 'चलिए शुरू करें',
  'Mark done': 'हो गया दर्ज करें', 'Cost ₹': 'लागत ₹', 'Done on': 'कब हुआ', 'Done by': 'किसने किया', 'Next due': 'अगली बार', 'Repeat': 'दोहराएँ', 'Show to tenants': 'किरायेदारों को दिखाएँ',
};
// Text with names, months or amounts inside
const KIRAYA_HI_PATTERNS = [
  [/^Namaste (.+)$/, 'नमस्ते $1'], [/^Received in (.+)$/, '$1 में मिला'], [/^Spent in (.+)$/, '$1 में खर्च'], [/^Rent for (.+)$/, '$1 का किराया'],
  [/^Electricity used in (.+)$/, '$1 में बिजली खपत'], [/^(.+) bill$/, '$1 का बिल'], [/^Due (.+)$/, 'देय: $1'], [/^Paid (.+)$/, 'चुकाया: $1'],
  [/^(\d+) tenants? · (\d+) vacant$/, '$1 किरायेदार · $2 खाली'], [/^Total amount due$/, 'कुल देय रकम'], [/^Pay (₹[\d,.]+) with UPI app$/, 'UPI ऐप से $1 भरें'],
  [/^Pay (₹[\d,.]+) deposit with UPI$/, 'UPI से $1 जमानत भरें'], [/^(.+) still to pay$/, '$1 भरना बाकी'], [/^Profile (\d+)% complete$/, 'प्रोफ़ाइल $1% पूरी'],
  [/^Someone is at the gate$/, 'गेट पर कोई आया है'], [/^✓ Allow$/, '✓ आने दें'], [/^✗ Deny$/, '✗ मना करें'], [/^(.+) is at the gate$/, '$1 गेट पर हैं'],
  [/^Offline — showing saved data from (.+)\. Changes can't be saved now\.$/, 'ऑफ़लाइन — $1 का सेव डेटा दिख रहा है। अभी बदलाव सेव नहीं होंगे।'],
  [/^📴 Offline — showing saved data from (.+)\. Changes can't be saved now\.$/, '📴 ऑफ़लाइन — $1 का सेव डेटा दिख रहा है। अभी बदलाव सेव नहीं होंगे।'],
  [/^Verified by ([^·]+?)( · .+)?$/, '$1 द्वारा सत्यापित$2'], [/^Added by ([^·]+?)( · .+)?$/, '$1 द्वारा जोड़ा$2'], [/^Made by (.+)$/, '$1 द्वारा बनाया'], [/^(.+) \/ month, due on (\d+) of the month before \(paid in advance\)$/, '$1 / महीना, पिछले महीने की $2 तारीख़ तक (अग्रिम)'],
  [/^(.+) \/ month, due on (\d+)$/, '$1 / महीना, $2 तारीख़ तक'], [/^(.+) bill due (.+)$/, '$1 का बिल, आख़िरी तारीख़ $2'], [/^Accepted by tenant$/, 'किरायेदार ने स्वीकार किया'], [/^Waiting for tenant to accept$/, 'किरायेदार की स्वीकृति का इंतज़ार'],
  [/^Kiraya app version (.+)$/, 'किराया ऐप संस्करण $1'], [/^version (.+)$/, 'संस्करण $1'],
];

let KIRAYA_LANG = 'en';
try { KIRAYA_LANG = localStorage.getItem('kiraya_lang') || 'en'; } catch { /* ignore */ }

function kirayaTr(text) {
  const k = text.trim();
  if (!k) return text;
  const h = KIRAYA_HI[k];
  if (h) return text.replace(k, h);
  for (const [re, rep] of KIRAYA_HI_PATTERNS) if (re.test(k)) return text.replace(k, k.replace(re, rep));
  // "+ Add", "🪑 Furniture & fittings", "Amount due · Jan 2027…": translate the word part
  const m = k.match(/^([^A-Za-z]+)([A-Za-z].*)$/);
  if (m) { const t = kirayaTr(m[2]); if (t !== m[2]) return text.replace(k, m[1] + t); }
  const d = k.match(/^([A-Za-z][^·]*?) · (.+)$/);
  if (d) { const t = kirayaTr(d[1]); if (t !== d[1]) return text.replace(k, t + ' · ' + d[2]); }
  return text;
}
function kirayaTranslate(root) {
  if (KIRAYA_LANG !== 'hi' || !root) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement && !['SCRIPT', 'STYLE', 'TEXTAREA'].includes(n.parentElement.tagName) && !n.parentElement.closest('[data-notr]') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
  const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const n of nodes) { const t = kirayaTr(n.nodeValue); if (t !== n.nodeValue) n.nodeValue = t; }
  const els = root.querySelectorAll ? root.querySelectorAll('[placeholder],[title],[aria-label]') : [];
  for (const el of els) for (const a of ['placeholder', 'title', 'aria-label']) { const v = el.getAttribute(a); if (v) { const t = kirayaTr(v); if (t !== v) el.setAttribute(a, t); } }
}
function kirayaSetLang(l) {
  try { localStorage.setItem('kiraya_lang', l); } catch { /* ignore */ }
  location.reload();
}
if (KIRAYA_LANG === 'hi') {
  document.documentElement.lang = 'hi';
  const start = () => {
    kirayaTranslate(document.body);
    let busy = false;
    new MutationObserver((muts) => {
      if (busy) return; busy = true;
      try { for (const m of muts) { if (m.type === 'characterData') kirayaTranslate(m.target.parentElement); else m.addedNodes.forEach((n) => (n.nodeType === 1 ? kirayaTranslate(n) : n.nodeType === 3 && n.parentElement && kirayaTranslate(n.parentElement))); } } finally { busy = false; }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
}
// ---- owner, staff & settings screens ----
Object.assign(KIRAYA_HI, {
  'Add building': 'बिल्डिंग जोड़ें', 'Add unit': 'यूनिट जोड़ें', 'Add charge': 'शुल्क जोड़ें', 'Add common jobs': 'आम काम जोड़ें', 'Add item to check': 'जाँच के लिए सामान जोड़ें', 'Add ticked': 'चुने हुए जोड़ें',
  'Add the cost to expenses': 'लागत को खर्च में जोड़ें', 'Add tenants to each unit': 'हर यूनिट में किरायेदार जोड़ें', 'Add your building and its rooms/flats/shops': 'अपनी बिल्डिंग और उसके कमरे/फ़्लैट/दुकानें जोड़ें',
  'Additional terms (optional)': 'अतिरिक्त शर्तें (ज़रूरी नहीं)', 'Advance': 'अग्रिम', 'Age': 'उम्र', 'Agreement saved': 'अनुबंध सेव हो गया', 'Amenities': 'सुविधाएँ', 'Amount spent ₹': 'खर्च की रकम ₹',
  'App & receipts': 'ऐप और रसीदें', 'App login': 'ऐप लॉग इन', 'Area': 'क्षेत्र', 'Area (sq ft)': 'क्षेत्रफल (वर्ग फ़ुट)', 'Area / shop': 'इलाका / दुकान', 'Assign': 'सौंपें', 'Available': 'उपलब्ध', 'Available from': 'कब से उपलब्ध',
  'Back up now': 'अभी बैकअप लें', 'Backups in Google Drive': 'Google Drive में बैकअप', 'Bank a/c & IFSC': 'बैंक खाता और IFSC', 'Bedroom, Kitchen…': 'बेडरूम, रसोई…', 'Both equally': 'दोनों बराबर',
  'Brand, model, colour': 'ब्रांड, मॉडल, रंग', 'Building': 'बिल्डिंग', 'Business': 'व्यवसाय', 'Business (for shops)': 'व्यवसाय (दुकानों के लिए)', 'Calendar': 'कैलेंडर', 'Caption': 'कैप्शन',
  'Charge added': 'शुल्क जुड़ गया', 'Charges': 'शुल्क', 'Clauses': 'शर्तें', 'Commercial / shop / office': 'व्यावसायिक / दुकान / ऑफ़िस', 'Common building jobs': 'बिल्डिंग के आम काम', 'Contact': 'संपर्क',
  'Cost': 'लागत', 'Cost of this repair': 'इस मरम्मत की लागत', 'Cost saved to expenses': 'लागत खर्च में सेव हो गई', 'Current': 'अभी का', 'Date of signing': 'हस्ताक्षर की तारीख़', 'Deduct from deposit ₹': 'जमानत से काटें ₹',
  'Deductions / note': 'कटौती / नोट', 'Default due day': 'सामान्य देय तारीख़', 'Delete bill': 'बिल हटाएँ', 'Delete building': 'बिल्डिंग हटाएँ', 'Delete item': 'सामान हटाएँ', 'Delete job': 'काम हटाएँ', 'Delete unit': 'यूनिट हटाएँ',
  'Deposit & agreement': 'जमानत और अनुबंध', 'Deposit already received ₹': 'पहले से मिली जमानत ₹', 'Deposit note': 'जमानत नोट', 'Deposit refunded ₹': 'लौटाई जमानत ₹', 'Deposit ₹': 'जमानत ₹',
  'Dues to collect': 'वसूली बाकी', 'Each paragraph becomes a clause': 'हर पैराग्राफ़ एक शर्त बनेगा', 'Edit building': 'बिल्डिंग बदलें', 'Edit unit': 'यूनिट बदलें', 'Electricity ₹ per unit': 'बिजली ₹ प्रति यूनिट',
  'Every (months)': 'हर (महीने)', 'Expense category': 'खर्च श्रेणी', 'Export & backup': 'एक्सपोर्ट और बैकअप', 'Features': 'सुविधाएँ', 'Finish — send to tenant': 'पूरा करें — किरायेदार को भेजें', 'Floor': 'मंज़िल',
  'For month': 'महीने के लिए', 'For tenant': 'किरायेदार के लिए', 'For unit': 'यूनिट के लिए', 'For what': 'किसलिए', 'Furnishing': 'फ़र्नीचर', 'Give this job to': 'यह काम किसे दें',
  'Grace days after due': 'देय के बाद छूट के दिन', 'Guests may stay (days)': 'मेहमान कितने दिन रुक सकते हैं', 'ID proof': 'पहचान पत्र', 'Identity check': 'पहचान जाँच', 'Included in rent': 'किराये में शामिल',
  'Increase %': 'बढ़ोतरी %', 'Jobs': 'काम', 'Joined on': 'जुड़ने की तारीख़', 'Last backup': 'आख़िरी बैकअप', 'Legal checks': 'कानूनी जाँच', 'Lock-in (months)': 'लॉक-इन (महीने)', 'Make bills automatically': 'बिल अपने-आप बनाएँ',
  'Monthly bills': 'मासिक बिल', 'Monthly salaries': 'मासिक वेतन', 'Monthly salary ₹': 'मासिक वेतन ₹', 'Month': 'महीना', 'Months': 'महीने', 'Money': 'पैसा', 'Moved out — unit is now vacant': 'मकान खाली — यूनिट अब खाली है',
  'Mobile (login)': 'मोबाइल (लॉग इन)', 'Mobile (also their login)': 'मोबाइल (यही उनका लॉग इन)', 'No expenses this month': 'इस महीने कोई खर्च नहीं', 'No jobs yet': 'अभी कोई काम नहीं', 'No tenants yet': 'अभी कोई किरायेदार नहीं',
  'No units yet': 'अभी कोई यूनिट नहीं', 'No vacant units right now 🎉': 'अभी कोई यूनिट खाली नहीं 🎉', 'Nobody has dues 🎉': 'किसी का बकाया नहीं 🎉', 'Not allowed': 'अनुमति नहीं', 'Not done yet': 'अभी नहीं हुआ',
  'Notice period (days)': 'नोटिस अवधि (दिन)', 'Open PDF': 'PDF खोलें', 'Other ₹': 'अन्य ₹', 'Own connection (tenant pays board)': 'अपना कनेक्शन (किरायेदार बिजली बोर्ड को भरेगा)', 'Owned by': 'मालिक',
  'Paid so far': 'अब तक दिया', 'Pets': 'पालतू जानवर', 'Photo / bill': 'फ़ोटो / बिल', 'Place of signing': 'हस्ताक्षर का स्थान', 'Premises': 'परिसर', 'Premises use': 'परिसर का उपयोग', 'Private notes': 'निजी नोट्स',
  'Quick add common items': 'आम सामान जल्दी जोड़ें', 'Rates': 'रेट', 'Rating': 'रेटिंग', 'Refund within (days)': 'कितने दिन में लौटानी है', 'Remind days before': 'कितने दिन पहले याद दिलाएँ', 'Remove vendor': 'वेंडर हटाएँ',
  'Rent ₹ / month': 'किराया ₹ / महीना', 'Rent increase': 'किराया बढ़ोतरी', 'Rent is paid to': 'किराया किसे जाता है', 'Rent paid in advance': 'किराया पहले देना है', 'Rent agreements': 'किराया अनुबंध', 'Residential': 'आवासीय',
  'Rules': 'नियम', 'Save & make PDF': 'सेव करें और PDF बनाएँ', 'Save settings': 'सेटिंग्स सेव करें', 'Staff': 'स्टाफ़', 'Staff added': 'स्टाफ़ जुड़ गया', 'Stamp & registration paid by': 'स्टांप और रजिस्ट्री का खर्च कौन देगा',
  'Stamp paper & witnesses': 'स्टांप पेपर और गवाह', 'Stamp paper value / e-stamp no.': 'स्टांप पेपर मूल्य / ई-स्टांप नंबर', 'Starts on': 'शुरू', 'State law': 'राज्य कानून', 'Sub-meter, per unit': 'सब-मीटर, प्रति यूनिट',
  'Term': 'अवधि', 'Tick some items': 'कुछ सामान चुनें', 'Tick some jobs': 'कुछ काम चुनें', 'Tick what this unit has': 'इस यूनिट में जो है वह चुनें', 'Units': 'यूनिट', 'Unit name': 'यूनिट का नाम', 'Unit added': 'यूनिट जुड़ गई',
  'Upcoming': 'आने वाले', 'Usual deposit ₹': 'सामान्य जमानत ₹', 'Usual rent ₹': 'सामान्य किराया ₹', 'Usual vendor': 'सामान्य वेंडर', 'Value ₹ (each)': 'कीमत ₹ (प्रति)', 'Vendor': 'वेंडर', 'Water ₹': 'पानी ₹',
  'Witness 1 name': 'गवाह 1 नाम', 'Witness 1 address': 'गवाह 1 पता', 'Witness 2 name': 'गवाह 2 नाम', 'Witness 2 address': 'गवाह 2 पता', 'With permission': 'अनुमति से', 'Works in': 'काम करते हैं',
  'Your phones': 'आपके फ़ोन', 'Your code': 'आपका कोड', '🟢 Later': '🟢 बाद में', '🟠 Due soon': '🟠 जल्द', '🔴 Overdue': '🔴 देरी', '— nobody —': '— कोई नहीं —', '— staff / self —': '— स्टाफ़ / खुद —', '— All —': '— सभी —',
  'Language': 'भाषा', '📦 Give notice to leave': '📦 मकान छोड़ने का नोटिस दें', 'Give notice to leave': 'मकान छोड़ने का नोटिस दें', 'I will leave on': 'मैं इस तारीख़ को छोड़ूँगा/छोड़ूँगी',
  'Send notice': 'नोटिस भेजें', 'Notice saved': 'नोटिस सेव हो गया', 'Withdraw notice — I am staying': 'नोटिस वापस लें — मैं रहूँगा/रहूँगी', 'Notice withdrawn': 'नोटिस वापस लिया',
  'Check-in': 'चेक-इन', 'Start check-in': 'चेक-इन शुरू करें', '👋 Welcome! Complete your check-in': '👋 स्वागत है! अपना चेक-इन पूरा करें', 'About you': 'आपके बारे में', 'Family & contacts': 'परिवार और संपर्क',
  'Your photo': 'आपकी फ़ोटो', 'ID proof': 'पहचान पत्र', 'House rules': 'घर के नियम', 'Next': 'आगे', 'Back': 'पीछे', 'Finish check-in': 'चेक-इन पूरा करें', 'Check-in complete': 'चेक-इन पूरा हुआ',
  'I have read and accept the house rules': 'मैंने घर के नियम पढ़ लिए हैं और मानता/मानती हूँ', 'Upload this document': 'यह दस्तावेज़ अपलोड करें', 'Go to home': 'होम पर जाएँ',
  'Parent / guardian': 'माता-पिता / अभिभावक', 'Parent / local guardian (for students)': 'माता-पिता / स्थानीय अभिभावक (विद्यार्थियों के लिए)', 'Emergency contact': 'आपातकालीन संपर्क',
  'Enquiries': 'पूछताछ', 'Enquiries & visits': 'पूछताछ और विज़िट', '📦 Leaving soon': '📦 जल्द जाने वाले', 'Your branding': 'आपकी ब्रांडिंग', 'Upload logo': 'लोगो अपलोड करें', 'Colour': 'रंग', 'Save readings': 'रीडिंग सेव करें', 'Meter readings': 'मीटर रीडिंग', '🔗 Combine': '🔗 मिलाएँ', 'Combine': 'मिलाएँ', 'Split': 'अलग करें', 'Name of the combined unit': 'मिली हुई यूनिट का नाम', 'Units to join (vacant only)': 'जोड़ने वाली यूनिट (केवल खाली)', '📷 Take photo': '📷 फ़ोटो लें', '📁 Gallery / PDF': '📁 गैलरी / PDF', '🖼️ Choose photo': '🖼️ फ़ोटो चुनें', 'Front side': 'आगे का हिस्सा', 'Your units': 'आपकी यूनिट',
  '✓ Photo ready — tap a button again to change it': '✓ फ़ोटो तैयार — बदलने के लिए फिर से बटन दबाएँ', 'Units in this agreement': 'इस अनुबंध में यूनिट', '+ Add another unit': '+ एक और यूनिट जोड़ें',
  'Link an existing tenancy': 'पहले से बनी किरायेदारी जोड़ें', 'Unlink': 'अलग करें', 'Add unit': 'यूनिट जोड़ें', 'Unit added': 'यूनिट जुड़ गई', 'Linked': 'जुड़ गया', 'Forgot PIN / password?': 'पिन / पासवर्ड भूल गए?', 'Forgot PIN / password': 'पिन / पासवर्ड भूल गए', 'Send code': 'कोड भेजें', 'Sending…': 'भेज रहे हैं…',
  "We'll email a 6-digit code to the email saved in your profile.": 'हम आपकी प्रोफ़ाइल में दर्ज ईमेल पर 6 अंकों का कोड भेजेंगे।', '← Back to log in': '← लॉग इन पर वापस', 'Check your email': 'अपना ईमेल देखें',
  'Code from the email': 'ईमेल में आया कोड', 'New PIN (4 to 8 digits)': 'नया पिन (4 से 8 अंक)', 'New PIN again': 'नया पिन दोबारा', 'Set new PIN & log in': 'नया पिन सेव करें और लॉग इन करें',
  'Send a new code': 'नया कोड भेजें', "Can't send a code": 'कोड नहीं भेजा जा सका', '← Back': '← वापस', 'Owner locked out?': 'मालिक लॉग इन नहीं कर पा रहे?', '📧 Add your email': '📧 अपना ईमेल जोड़ें',
  'New PIN saved': 'नया पिन सेव हो गया', 'Your email (to reset a forgotten password)': 'आपका ईमेल (भूला पासवर्ड बदलने के लिए)', 'edited': 'बदला गया', '↺ Undo my clause edits': '↺ मेरे बदलाव हटाएँ', 'Switch language': 'भाषा बदलें', 'Undo edits': 'बदलाव हटाएँ', 'Upload agreement': 'अनुबंध अपलोड करें', 'Upload rent agreement': 'किराया अनुबंध अपलोड करें', 'Uploaded': 'अपलोड किया', 'Hidden from tenant': 'किरायेदार से छिपा',
  'Show to tenant': 'किरायेदार को दिखाएँ', 'Hide from tenant': 'किरायेदार से छिपाएँ', 'Agreement uploaded': 'अनुबंध अपलोड हो गया', 'PDF or photos of the pages': 'PDF या पन्नों की फ़ोटो',
  'Tenant can see and download it': 'किरायेदार इसे देख व डाउनलोड कर सकता है', 'Make rent agreement': 'किराया अनुबंध बनाएँ', 'Rent agreement': 'किराया अनुबंध', 'Draft': 'मसौदा', 'Final': 'अंतिम', 'Edit rent agreement': 'किराया अनुबंध बदलें', '💾 Save draft': '💾 मसौदा सेव करें', '👁️ Preview PDF': '👁️ PDF देखें',
  '✓ Finalise agreement': '✓ अनुबंध अंतिम करें', 'Preview PDF': 'PDF देखें', '✓ Finalise': '✓ अंतिम करें', '✏️ Edit': '✏️ बदलें', 'Copy to new draft': 'नए मसौदे में कॉपी करें', 'Draft saved': 'मसौदा सेव हो गया',
  'Agreement is final': 'अनुबंध अंतिम हो गया', 'Open draft PDF': 'मसौदा PDF खोलें', 'Keep editing': 'बदलाव जारी रखें', 'Finalise': 'अंतिम करें', 'Report a problem in my unit': 'मेरी यूनिट में समस्या बताएँ', 'ID & verification documents': 'पहचान और सत्यापन दस्तावेज़', 'Submitted To Police': 'पुलिस को दिया',
  'Verified By Police': 'पुलिस ने सत्यापित किया', 'Not Done': 'नहीं हुआ', 'tap': 'टैप करें', 'Unit owner': 'यूनिट मालिक', 'Building': 'बिल्डिंग', 'Inside': 'अंदर', 'Visitors today': 'आज के मेहमान',
  'Move-in': 'आते समय', 'Move-out': 'जाते समय', 'Amount due': 'देय रकम', 'Rent agreements': 'किराया अनुबंध', 'Repair': 'मरम्मत', 'Expected': 'अपेक्षित', 'App lock': 'ऐप लॉक',
});
