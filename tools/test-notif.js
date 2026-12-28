// 알림 분석기 테스트.  실행: node tools/test-notif.js
// 문구는 각 은행·카드사 알림의 일반적인 형식을 본뜬 예시입니다 (실제 문구는 앱 버전에 따라 다를 수 있음).
const N = require('../docs/notif.js');

const EXP = [
  { id: 'food', name: '식비' }, { id: 'cafe', name: '카페·간식' }, { id: 'transport', name: '교통' },
  { id: 'housing', name: '주거·통신' }, { id: 'living', name: '생활용품' },
  { id: 'shopping', name: '쇼핑' }, { id: 'health', name: '의료·건강' }, { id: 'beauty', name: '미용' }, { id: 'leisure', name: '문화·여가' },
  { id: 'travel', name: '여행' }, { id: 'edu', name: '교육' }, { id: 'gift', name: '경조사·선물' }, { id: 'dues', name: '회비' }, { id: 'etc_e', name: '기타' },
];
const INC = [
  { id: 'salary', name: '급여' }, { id: 'bonus', name: '상여' }, { id: 'interest', name: '이자·투자' },
  { id: 'refund', name: '환급' }, { id: 'allowance', name: '용돈' }, { id: 'etc_i', name: '기타' },
];

const cases = [
  // ---- OCBC / UOB / Citi (문자·앱 알림) ----
  { app: 'Messages', title: 'OCBC', text: 'OCBC: Your OCBC card ending 1234 was used for SGD 23.50 at FAIRPRICE XTRA - JURONG on 17/11/2026 12:30 PM. If unauthorised, call 1800 363 3333.',
    want: { type: 'expense', amount: 23.5, currency: 'SGD', merchant: 'FAIRPRICE XTRA', cat: 'living' } },
  { app: 'Messages', title: '72222', text: 'A transaction of SGD 12.80 was made with your UOB Card ending 5678 on 17/11/26 at GRAB*FOOD. If unauthorised, call 24/7 Fraud Hotline now',
    want: { type: 'expense', amount: 12.8, currency: 'SGD', merchant: 'GRAB FOOD', cat: 'food' } },
  { app: 'Citi Mobile', title: 'Citi Alerts', text: 'A purchase of SGD 45.00 was charged to your Citi card ending 9999 at NETFLIX.COM on 17 Nov 2026.',
    want: { type: 'expense', amount: 45, currency: 'SGD', merchant: 'NETFLIX.COM', cat: 'leisure' } },
  { app: 'OCBC', title: 'Transaction alert', text: 'SGD 12.50 debited from your account 601-123456-001. Avail bal SGD 1,234.56',
    want: { type: 'expense', amount: 12.5, currency: 'SGD' } },
  { app: 'UOB TMRW', title: 'PayNow', text: 'You have sent SGD 50.00 to JOHN TAN via PayNow.',
    want: { type: 'expense', amount: 50, currency: 'SGD', merchant: 'JOHN TAN', cat: 'etc_e' } },
  { app: 'OCBC', title: 'PayNow received', text: 'You have received SGD 100.00 from ALICE LIM via PayNow.',
    want: { type: 'income', amount: 100, currency: 'SGD', merchant: 'ALICE LIM', cat: 'etc_i' } },
  { app: 'OCBC', title: 'Incoming funds', text: 'SALARY credited SGD 5,200.00 to your account 601-123456-001.',
    want: { type: 'income', amount: 5200, currency: 'SGD', cat: 'salary' } },
  // ---- Grab / YouTrip / Trust ----
  { app: 'Grab', title: 'Payment successful', text: "You've paid S$8.90 to Hawker Chan using GrabPay Wallet.",
    want: { type: 'expense', amount: 8.9, currency: 'SGD', merchant: 'Hawker Chan', cat: 'food' } },
  { app: 'Grab', title: 'Thanks for riding with Grab', text: 'You paid S$14.20 for your ride. Charged to Mastercard 1234.',
    want: { type: 'expense', amount: 14.2, currency: 'SGD' } },
  { app: 'YouTrip', title: 'YouTrip', text: 'You spent SGD 15.00 at UNIQLO ION ORCHARD',
    want: { type: 'expense', amount: 15, currency: 'SGD', merchant: 'UNIQLO ION ORCHARD', cat: 'shopping' } },
  { app: 'YouTrip', title: 'YouTrip', text: 'You spent JPY 1,200 at LAWSON (≈ SGD 10.85)',
    want: { type: 'expense', amount: 1200, currency: 'JPY', merchant: 'LAWSON', alt: { currency: 'SGD', amount: 10.85 } } },
  { app: 'Trust', title: 'Trust', text: 'You spent $6.50 at Toast Box',
    want: { type: 'expense', amount: 6.5, currency: null, merchant: 'Toast Box', cat: 'cafe' } },
  // ---- 한국 카드사·은행 ----
  { app: '메시지', title: '15881688', text: '[Web발신]\nKB국민카드1234승인\n홍*동님\n12,000원 일시불\n11/17 12:34\n스타벅스\n누적1,234,567원',
    want: { type: 'expense', amount: 12000, currency: 'KRW', merchant: '스타벅스', cat: 'cafe' } },
  { app: '신한 SOL페이', title: '신한카드', text: '신한카드(1234)승인 홍*동 32,500원(일시불)11/17 19:02 교촌치킨 누적1,234,567원',
    want: { type: 'expense', amount: 32500, currency: 'KRW', merchant: '교촌치킨', cat: 'food' } },
  { app: '삼성카드', title: '삼성카드 승인', text: '삼성1234승인 홍*동 4,500원 일시불 11/17 08:10 GS25 강남점 누적567,890원',
    want: { type: 'expense', amount: 4500, currency: 'KRW', merchant: 'GS25 강남점', cat: 'living' } },
  { app: '현대카드', title: '현대카드', text: '현대카드 승인 홍*동 89,000원 3개월 할부 11/17 14:20 쿠팡 누적 1,000,000원',
    want: { type: 'expense', amount: 89000, currency: 'KRW', merchant: '쿠팡', cat: 'shopping' } },
  { app: '토스', title: '토스뱅크', text: '스타벅스 강남점에서 6,500원 결제했어요',
    want: { type: 'expense', amount: 6500, currency: 'KRW', merchant: '스타벅스 강남점', cat: 'cafe' } },
  { app: '카카오톡', title: 'KB국민카드', text: '[KB국민카드] 승인 안내\n카드: 1234\n금액: 15,000원\n일시: 11/17 12:34\n가맹점: 카카오T 택시',
    want: { type: 'expense', amount: 15000, currency: 'KRW', merchant: '카카오T 택시', cat: 'transport' } },
  { app: 'KB국민카드', title: 'KB국민카드', text: 'KB국민카드1234 해외승인 홍*동 USD 12.50 11/17 12:34 AMAZON',
    want: { type: 'expense', amount: 12.5, currency: 'USD', merchant: 'AMAZON', cat: 'shopping' } },
  // ---- 환불·결제취소: 지출에서 빼는 항목 (카테고리는 원래 지출처럼 추정) ----
  { app: 'KB국민카드', title: 'KB국민카드', text: 'KB국민카드1234 승인취소 홍*동 12,000원 11/17 12:34 스타벅스',
    want: { type: 'income', refund: true, amount: 12000, currency: 'KRW', merchant: '스타벅스', cat: 'cafe' } },
  { app: '메시지', title: '15447200', text: '[Web발신] 신한카드(1234)취소승인 홍*동 32,500원 11/17 19:40 교촌치킨',
    want: { type: 'income', refund: true, amount: 32500, currency: 'KRW', merchant: '교촌치킨', cat: 'food' } },
  { app: '토스', title: '토스뱅크', text: '스타벅스 강남점 결제가 취소됐어요 6,500원',
    want: { type: 'income', refund: true, amount: 6500, currency: 'KRW', merchant: '스타벅스 강남점', cat: 'cafe' } },
  { app: 'Citi Mobile', title: 'Citi Alerts', text: 'Refund of SGD 12.50 from SHOPEE has been credited to your Citi card ending 9999.',
    want: { type: 'income', refund: true, amount: 12.5, currency: 'SGD', merchant: 'SHOPEE', cat: 'shopping' } },
  { app: 'OCBC', title: 'Transaction reversed', text: 'Your transaction of SGD 45.00 at NETFLIX.COM has been reversed.',
    want: { type: 'income', refund: true, amount: 45, currency: 'SGD', merchant: 'NETFLIX.COM', cat: 'leisure' } },
  { app: 'Grab', title: 'Order cancelled', text: 'Your GrabFood order from Hawker Chan was cancelled. S$8.90 has been refunded to your GrabPay Wallet.',
    want: { type: 'income', refund: true, amount: 8.9, currency: 'SGD', merchant: 'Hawker Chan', cat: 'food' } },
  // ---- KB스타뱅킹 계좌 입출금 알림 (가맹점 이름이 잘려서 옴) ----
  { app: 'KB Star Banking', title: '출금 8,000원', text: '홍*동님 11/18 09:59 123456**789 카카오_택 체크카드출금 8,000 잔액1,234,567',
    want: { type: 'expense', refund: false, amount: 8000, currency: 'KRW', merchant: '카카오_택', cat: 'transport' } },
  { app: 'KB Star Banking', title: '출금 9,400원', text: '홍*동님 11/18 12:15 123456**789 카카오T일 체크카드출금 9,400 잔액1,225,167',
    want: { type: 'expense', amount: 9400, currency: 'KRW', merchant: '카카오T일', cat: 'transport' } },
  { app: 'KB Star Banking', title: '출금 120,000원', text: '홍*동님 11/18 11:54 123456**789 연세튼튼치 체크카드출금 120,000 잔액1,105,167',
    want: { type: 'expense', amount: 120000, currency: 'KRW', merchant: '연세튼튼치' } },
  { app: 'KB Star Banking', title: '출금 33,000원', text: '홍*동님 11/18 17:20 123456**789 준오헤어강 체크카드출금 33,000 잔액1,072,067',
    want: { type: 'expense', amount: 33000, currency: 'KRW', merchant: '준오헤어강', cat: 'beauty' } },
  { app: 'YouTrip', title: 'YouTrip', text: 'You spent SGD 45.00 at NAILS GLAMOUR ORCHARD',
    want: { type: 'expense', amount: 45, currency: 'SGD', merchant: 'NAILS GLAMOUR ORCHARD', cat: 'beauty' } },
  { app: 'YouTrip', title: 'YouTrip', text: 'You spent SGD 8.50 at BROWNIE POINTS BAKERY',
    want: { type: 'expense', amount: 8.5, currency: 'SGD', merchant: 'BROWNIE POINTS BAKERY', cat: 'cafe' } },
  // ---- Google Wallet: $만 오지만 UOB 카드라 싱가포르 달러 ----
  { app: 'Google Wallet', title: 'BUS/MRT', text: '$4.15 with UOB One Debit VISA ••1234',
    want: { type: 'expense', amount: 4.15, currency: 'SGD', merchant: 'BUS/MRT', cat: 'transport' } },
  // 가게 이름 속 bal·limit은 잔액·한도 문구가 아님
  { app: 'Google Wallet', title: 'WWW.TADA.GLOBAL', text: '$18.40 with UOB One Debit VISA ••1234',
    want: { type: 'expense', amount: 18.4, currency: 'SGD', merchant: 'WWW.TADA.GLOBAL', cat: 'transport' } },
  { app: 'Google Wallet', title: 'NEW BALANCE', text: '$120.00 with UOB One Debit VISA ••1234',
    want: { type: 'expense', amount: 120, currency: 'SGD', merchant: 'NEW BALANCE' } },
  { app: 'Google Wallet', title: 'Bali Thai', text: '$9.00 with OCBC Rewards Mastercard ••1234',
    want: { type: 'expense', amount: 9, currency: 'SGD', merchant: 'Bali Thai' } },
  { app: 'Google Wallet', title: 'WWW.TADA.GLOBAL', text: '-$18.40 was refunded to UOB One Debit VISA ••1234',
    want: { type: 'income', refund: true, amount: 18.4, currency: 'SGD', merchant: 'WWW.TADA.GLOBAL' } },
  // 숫자로 시작하는 가게
  { app: 'UOB TMRW', title: 'UOB TMRW', text: 'You made a NETS QR payment of SGD 5.50 to 123 NOODLE HOUSE on your a/c ending 1234 at 10:00AM SGT, 1 Dec 26. If unauthorised, call UOB 24/7 Fraud Hotline.',
    want: { type: 'expense', amount: 5.5, currency: 'SGD', merchant: '123 NOODLE HOUSE' } },
  { app: 'UOB TMRW', title: 'UOB - Transaction Alert', text: 'A transaction of SGD 3.50 was made with your UOB Card ending 1234 on 22/12/26 at 7-ELEVEN PUNGGOL. If unauthorised, call 24/7 Fraud Hotline now',
    want: { type: 'expense', amount: 3.5, currency: 'SGD', merchant: '7-ELEVEN PUNGGOL', cat: 'living' } },
  { app: 'UOB TMRW', title: 'UOB TMRW', text: 'You made a payment of SGD 8.00 at 10:00AM on 1 Dec 26.',
    want: { type: 'expense', amount: 8, currency: 'SGD', merchant: 'UOB TMRW' } },
  // 환불 문자 끝의 'next statement'는 명세서 안내가 아님
  { app: 'Messages', title: 'UOB', text: 'A refund of SGD55.30 from Trip.com has been made to your UOB card ending 1234 on 22 Nov 2026. The refund will be posted in your next statement.',
    want: { type: 'income', refund: true, amount: 55.3, currency: 'SGD', merchant: 'Trip.com', cat: 'travel' } },
  // UOB 결제 승인 요청: 가맹점은 'to' 뒤
  { app: 'UOB TMRW', title: 'UOB TMRW', text: 'Tap here to approve or reject your payment of SGD 25.00 to SHOPEE_SG with your UOB card ending with 1234 on 27 Nov 2026, 12:03 PM SGT',
    want: { type: 'expense', amount: 25, currency: 'SGD', merchant: 'SHOPEE_SG' } },
  // 송금: 받는 사람이 메모
  { app: '카카오뱅크', title: '출금 30,000원', text: '입출금통장(1234) → 김철수\n잔액 100,000원',
    want: { type: 'expense', amount: 30000, currency: 'KRW', merchant: '김철수' } },
  // 모임통장으로 보낸 돈 → 회비
  { app: '카카오뱅크', title: '출금 30,000원', text: '입출금통장(1234) → 축구동호회 모임통장\n잔액 100,000원',
    want: { type: 'expense', amount: 30000, currency: 'KRW', cat: 'dues' } },
  // 통신비 → 주거·통신
  { app: 'Gmail', title: 'GOMO by Singtel', text: 'Your GOMO plan has renewed. SGD 13.99 has been charged to your card ending 1234.',
    want: { type: 'expense', amount: 13.99, currency: 'SGD', cat: 'housing' } },
  // ATM 출금은 'ATM 출금'으로 기록
  { app: 'KB Star Banking', title: '출금 100,000원', text: '홍*동님 11/26 14:35 123456**789 ATM출금 100,000 잔액1,000,000',
    want: { type: 'expense', amount: 100000, currency: 'KRW', merchant: 'ATM 출금' } },
  // ---- KB Pay 카드 사용 알림 (가맹점 이름이 온전함 → KB스타뱅킹 출금 알림보다 우선) ----
  { app: 'KB Pay', title: 'KB Pay', text: 'KB국민체크(1234) 홍*동님 11/24 18:42 11,586원 행복온누리약국 사용',
    want: { type: 'expense', amount: 11586, currency: 'KRW', merchant: '행복온누리약국', cat: 'health' } },
  { app: 'KB Pay', title: 'KB Pay', text: 'KB국민체크(1234) 홍*동님 11/24 18:35 30,480원 송도스포츠 정형외과 사용',
    want: { type: 'expense', amount: 30480, currency: 'KRW', merchant: '송도스포츠 정형외과', cat: 'health' } },
  { app: 'KB Pay', title: 'KB Pay', text: 'KB국민체크(1234) 홍*동님 11/19 15:08 6,400원 카카오T택시 취소',
    want: { type: 'income', refund: true, amount: 6400, currency: 'KRW', merchant: '카카오T택시', cat: 'transport' } },
  // 출금취소 = 결제 취소 (가맹점 이름 없이 옴 → 앱에서 같은 금액의 직전 결제를 찾아 맞춤)
  { app: 'KB Star Banking', title: '입금 8,900원', text: '홍*동님 11/18 11:57 123456**789 출금취소 8,900 잔액1,114,067',
    want: { type: 'income', refund: true, amount: 8900, currency: 'KRW', merchant: '' } },
  { app: 'KB Star Banking', title: '입금 50,000원', text: '홍*동님 11/18 13:00 123456**789 김철수 입금 50,000 잔액1,164,067',
    want: { type: 'income', refund: false, amount: 50000, currency: 'KRW' } },
  // 취소 '수수료'는 환불이 아니라 지출
  { app: 'Grab', title: 'Booking cancelled', text: 'A cancellation fee of S$4.00 has been charged to your card ending 1234.',
    want: { type: 'expense', refund: false, amount: 4, currency: 'SGD' } },
  // 단순 입금은 환불 아님 (앱에서 기록 안 함)
  { app: '카카오뱅크', title: '입금', text: '[입금] 1,000,000원 홍길동 잔액 2,345,678원',
    want: { type: 'income', refund: false, amount: 1000000, currency: 'KRW' } },
  // KB스타뱅킹 카드출금( 괄호 잘림 파싱
  { app: 'KB Star Banking', title: '출금 28,000원', text: '홍*동님 12/03 18:47 123456**789      KB카드출금 카드출금(    28,000 잔액1,000,000',
    want: { type: 'expense', amount: 28000, currency: 'KRW', merchant: 'KB카드출금' } },
  // Grab 실결제 알림 (예약번호 추출)
  { app: 'Grab', title: '', text: 'Your Visa 0281 has been charged SGD 28.50 for booking A-A66WHGGGX5KRAV.',
    want: { type: 'expense', amount: 28.5, currency: 'SGD', bookingId: 'A-A66WHGGGX5KRAV' } },
  // UOB Grab 가승인·취소 알림 (예약번호 추출)
  { app: 'UOB TMRW', title: 'UOB - Transaction Alert', text: 'A transaction of SGD 28.50 was made with your UOB Card ending 1234 on 08/12/26 at Grab* A-A66WHGGGX5KRAV. If unauthorised, call 24/7 Fraud Hotline now',
    want: { type: 'expense', amount: 28.5, currency: 'SGD', merchant: 'Grab A-A66WHGGGX5KRAV', bookingId: 'A-A66WHGGGX5KRAV', cat: 'transport' } },
  // ---- 기록하면 안 되는 알림 ----
  { app: 'WhatsApp', title: 'SPX', text: 'Hi Kiho, your parcel is at SPX Locker. Need more time? A paid collection extension is available by up to 3 days for just $0.50 per day.', want: null },
  { app: 'OCBC', title: 'OCBC OTP', text: 'Your OTP for transaction of SGD 25.00 at SHOPEE is 123456. Do not share it with anyone.', want: null },
  { app: 'UOB', title: 'UOB', text: 'Your card transaction of SGD 30.00 at XYZ PTE LTD was declined.', want: null },
  { app: 'WhatsApp', title: 'Mum', text: 'Can you buy dinner? I will give you $20 later', want: null },
  { app: '현대카드', title: '현대카드', text: '[현대카드] 12월 결제예정금액은 1,234,000원입니다.', want: null },
  { app: 'Shopee', title: 'Shopee', text: 'Flash sale! 50% off everything, from $1. Shop now!', want: null },
  // 청약·적금 등 저축 이체는 지출이 아님
  { app: '우리WON뱅킹', title: '우리WON뱅킹 입출금알림', text: '[출금] 114회-홍길동-청약 20,000원 1002-***-123***계좌 12/01 03:19:55', want: null },
  { app: 'KB Star Banking', title: '출금 700,000원', text: '홍*동님 11/23 21:05 123456**789 청년도약자동 기일출금 700,000 잔액1,000,000', want: null },
  // 결제 전 금액 보류: 실제 결제 알림이 따로 오므로 기록하지 않음
  { app: 'Grab', title: 'S$23.60 is currently on hold', text: "You'll only be charged the final amount once the service is complete. Any unused amount will be returned to your payment method.", want: null },
  { app: 'TADA', title: 'Authorisation Hold Placed', text: "$38.56 is on hold on your payment method. You'll only be charged the final amount when your trip is completed.", want: null },
  // 다른 은행 계좌로 보낸 이체, 아직 빠져나가지 않은 자동납부 안내
  { app: 'UOB TMRW', title: 'UOB TMRW', text: 'You made a one-time transfer of SGD 1000.00 to DBS BANK LTD a/c ending 1234 at 2:00PM SGT, 1 Dec 26.', want: null },
  { app: 'Messages', title: '114', text: '[통신사] 자동납부 인출일 안내 홍**님, 요금이 간편결제머니로 인출될 예정입니다. - 납부하실 금액: 45,000원 - 인출 예정일: 2026년 12월 1일(화)', want: null },
  { app: 'Google Wallet', title: 'BUS/MRT', text: 'Your card balance is $12.00', want: null },
  { app: 'UOB', title: 'UOB', text: 'Your credit card statement is ready. Statement balance SGD 1,234.56, minimum due SGD 50.00.', want: null },
];

let pass = 0, fail = 0;
for (const c of cases) {
  const p = N.parse(c);
  const errs = [];
  if (c.want === null) {
    if (p.ok) errs.push(`기록하면 안 되는데 인식됨: ${JSON.stringify(p)}`);
  } else if (!p.ok) {
    errs.push(`인식 실패: ${p.reason}`);
  } else {
    const w = c.want;
    if (p.type !== w.type) errs.push(`type ${p.type} ≠ ${w.type}`);
    if ('refund' in w && p.refund !== w.refund) errs.push(`refund ${p.refund} ≠ ${w.refund}`);
    if (p.amount !== w.amount) errs.push(`amount ${p.amount} ≠ ${w.amount}`);
    if ('currency' in w && p.currency !== w.currency) errs.push(`currency ${p.currency} ≠ ${w.currency}`);
    if ('merchant' in w && p.merchant !== w.merchant) errs.push(`merchant "${p.merchant}" ≠ "${w.merchant}"`);
    if ('bookingId' in w && p.bookingId !== w.bookingId) errs.push(`bookingId "${p.bookingId}" ≠ "${w.bookingId}"`);
    if (w.alt && !p.amounts.some(a => a.currency === w.alt.currency && a.amount === w.alt.amount)) errs.push(`대체 금액 ${w.alt.currency} ${w.alt.amount} 없음`);
    if (w.cat) {
      // 환불은 원래 지출과 같은 카테고리로 추정
      const asExpense = p.type === 'expense' || p.refund;
      const cat = N.guessCategory(p.merchant, asExpense ? 'expense' : 'income', [], asExpense ? EXP : INC, `${c.title} ${c.text}`);
      if (cat !== w.cat) errs.push(`cat ${cat} ≠ ${w.cat}`);
    }
  }
  const label = `${c.app} | ${c.text.replace(/\s+/g, ' ').slice(0, 60)}`;
  if (errs.length) { fail++; console.log(`✗ ${label}\n    ${errs.join('\n    ')}`); }
  else { pass++; console.log(`✓ ${label}`); }
}

// 같은 가맹점 과거 기록이 있으면 그 카테고리를 따름
const hist = [{ type: 'expense', cat: 'gift', memo: 'Hawker Chan' }];
const learned = N.guessCategory('HAWKER CHAN', 'expense', hist, EXP, '');
if (learned === 'gift') { pass++; console.log('✓ 과거 기록 기반 카테고리 추정'); }
else { fail++; console.log(`✗ 과거 기록 기반 카테고리 추정: ${learned}`); }

// 달마다·지점마다 바뀌는 끝 번호는 떼고 학습
for (const [memo, past, cat] of [['행복생명12-02', '행복생명11-02', 'health'], ['McDonalds 930151', 'McDonalds 930144', 'gift'], ['GS25 연수', 'CU 12', 'living']]) {
  const got = N.guessCategory(memo, 'expense', [{ type: 'expense', cat: past === 'CU 12' ? 'gift' : cat, memo: past }], EXP, '');
  if (got === cat) { pass++; console.log(`✓ 끝 번호가 다른 가맹점 학습 | ${memo}`); }
  else { fail++; console.log(`✗ 끝 번호가 다른 가맹점 학습 | ${memo}: ${got} ≠ ${cat}`); }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
