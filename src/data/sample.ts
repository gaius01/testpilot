// Realistic sample project used for first launch, demos and automated tests.
// IDs are deterministic so tests and generated reports are reproducible.
import type {
  AppData,
  CaseStatus,
  Defect,
  Execution,
  ExecutionStatus,
  Prd,
  Priority,
  Project,
  TestCase,
  TestType,
} from '../domain/types';

export const SAMPLE_PROJECT_ID = 'sample-shopease';
const P = SAMPLE_PROJECT_ID;
const CREATED = '2026-11-24T09:00:00.000Z';

const project: Project = {
  id: P,
  name: 'ShopEase Web Store – Release 2.4',
  description:
    'System and regression testing for the ShopEase e-commerce web application, release 2.4. ' +
    'Scope: authentication, product search, basket, checkout, payments API and user profile. ' +
    'Test environment: STAGING (https://staging.shopease.example), Chrome 131 / Firefox 133, API v2.',
  qaEngineer: 'G. Isaac',
  modules: ['Authentication', 'Product Search', 'Shopping Cart', 'Checkout', 'Payments API', 'User Profile'],
  environments: [
    { id: 'env-dev', name: 'Dev' },
    { id: 'env-uat', name: 'UAT' },
    { id: 'env-prod', name: 'Production' },
  ],
  currentEnvId: 'env-dev',
  stageHistory: [],
  createdAt: CREATED,
};

export const SAMPLE_PRD_ID = 'prd-promo-codes';

const prds: Prd[] = [
  {
    id: SAMPLE_PRD_ID,
    projectId: P,
    title: 'Checkout – Promo codes',
    ticketUrl: 'https://jira.example.com/browse/SHOP-120',
    content: [
      'Goal: let shoppers apply one promo code at checkout to get a discount.',
      '',
      'Requirements',
      '1. The checkout page has a "Promo code" field and an "Apply" button above the order total.',
      '2. A valid, active code applies its discount to the basket subtotal (before delivery). Percentage and fixed-amount codes are supported.',
      '3. Only one code can be applied per order. Applying a second code replaces the first.',
      '4. Codes are not case-sensitive and surrounding spaces are ignored.',
      '5. An expired code shows "This code has expired" and no discount is applied.',
      '6. An unknown code shows "This code is not valid" and no discount is applied.',
      '7. A code with a minimum spend shows "Spend £X or more to use this code" when the subtotal is below it.',
      '8. The applied code can be removed with "Remove"; the total goes back to the full price.',
      '9. The discount is shown as its own line in the order summary and on the confirmation email.',
      '',
      'Out of scope: gift cards, loyalty points, automatic promotions.',
    ].join('\n'),
    createdAt: CREATED,
    updatedAt: CREATED,
  },
];

type CaseRow = [
  caseId: string,
  module: string,
  feature: string,
  scenario: string,
  preconditions: string,
  steps: string,
  testData: string,
  expected: string,
  priority: Priority,
  type: TestType,
  status?: CaseStatus,
];

const rows: CaseRow[] = [
  ['TC-AUTH-001', 'Authentication', 'Login', 'Login with valid email and password',
    'User account exists and is active', '1. Open /login\n2. Enter registered email\n3. Enter correct password\n4. Click "Sign in"',
    'Email: qa.user1@shopease.example\nPassword: Valid#Pass123', 'User is redirected to the account dashboard and their first name is shown in the header', 'Critical', 'Smoke'],
  ['TC-AUTH-002', 'Authentication', 'Login', 'Login rejected with incorrect password',
    'User account exists', '1. Open /login\n2. Enter registered email\n3. Enter an incorrect password\n4. Click "Sign in"',
    'Email: qa.user1@shopease.example\nPassword: Wrong#Pass1', 'Generic error "Email or password is incorrect" is shown; user stays on /login; no account details are disclosed', 'High', 'Negative'],
  ['TC-AUTH-003', 'Authentication', 'Login', 'Account locks after 5 consecutive failed attempts',
    'User account exists with 0 failed attempts', '1. Attempt login with wrong password 5 times\n2. Attempt login with the correct password',
    'Email: qa.lock@shopease.example', 'After the 5th failure the account is locked for 15 minutes and a lockout message is shown; the correct password is also rejected during lockout', 'High', 'Negative'],
  ['TC-AUTH-004', 'Authentication', 'Password Reset', 'Request password reset link',
    'User account exists; test mailbox accessible', '1. Click "Forgot password"\n2. Enter registered email\n3. Submit\n4. Open the email received',
    'Email: qa.user2@shopease.example', 'Confirmation message shown; reset email arrives within 2 minutes with a single-use link valid for 30 minutes', 'High', 'Functional'],
  ['TC-AUTH-005', 'Authentication', 'Logout', 'Logout clears the session',
    'User is logged in', '1. Click account menu → "Sign out"\n2. Press browser Back button',
    '-', 'User is returned to the home page; pressing Back does not reveal account pages; session cookie is removed', 'Medium', 'Regression'],
  ['TC-SRCH-001', 'Product Search', 'Keyword Search', 'Search returns relevant products',
    'Catalogue contains products named "Running Shoes"', '1. Enter "running shoes" in the search bar\n2. Press Enter',
    'Keyword: running shoes', 'Results page lists matching products, most relevant first, with result count shown', 'High', 'Smoke'],
  ['TC-SRCH-002', 'Product Search', 'Keyword Search', 'Search with no matches shows empty state',
    '-', '1. Search for a nonsense keyword', 'Keyword: zzqxv123',
    '"No products found" message with search suggestions; no error is thrown', 'Medium', 'Negative'],
  ['TC-SRCH-003', 'Product Search', 'Filters', 'Filter results by price range and brand',
    'Search results exist for "shoes"', '1. Search "shoes"\n2. Set price £50–£100\n3. Tick brand "Stride"',
    'Price: 50–100\nBrand: Stride', 'Only Stride products priced £50–£100 are shown; active filters are displayed as removable chips', 'Medium', 'Functional'],
  ['TC-SRCH-004', 'Product Search', 'Keyword Search', 'Search input is protected against script injection',
    '-', '1. Enter a script payload in the search bar\n2. Press Enter', 'Keyword: <script>alert(1)</script>',
    'Payload is rendered as plain text; no script executes', 'High', 'Negative'],
  ['TC-CART-001', 'Shopping Cart', 'Add to Cart', 'Add an in-stock product to the cart',
    'Product SKU SE-1001 is in stock', '1. Open product SE-1001\n2. Select size 9\n3. Click "Add to basket"',
    'SKU: SE-1001, Size: 9', 'Mini-basket shows 1 item; basket total equals the product price', 'Critical', 'Smoke'],
  ['TC-CART-002', 'Shopping Cart', 'Update Quantity', 'Update item quantity recalculates totals',
    'Cart contains SE-1001 × 1 at £64.99', '1. Open basket\n2. Change quantity to 3',
    'Quantity: 3', 'Line total £194.97 and basket subtotal update immediately without page reload', 'High', 'Functional'],
  ['TC-CART-003', 'Shopping Cart', 'Update Quantity', 'Quantity cannot exceed available stock',
    'SE-1002 has 2 units in stock', '1. Add SE-1002 to basket\n2. Set quantity to 5',
    'SKU: SE-1002, Quantity: 5', 'Quantity is capped at 2 and message "Only 2 left in stock" is shown', 'Medium', 'Negative'],
  ['TC-CART-004', 'Shopping Cart', 'Persistence', 'Cart persists after logout and login',
    'Logged-in user with 2 items in cart', '1. Log out\n2. Log back in\n3. Open basket',
    'User: qa.user1', 'Both items remain in the basket with unchanged quantities', 'Medium', 'Regression'],
  ['TC-CHK-001', 'Checkout', 'Guest Checkout', 'Complete checkout as a guest',
    'Cart contains at least one item; user not logged in', '1. Click "Checkout"\n2. Choose "Continue as guest"\n3. Enter delivery address\n4. Select standard delivery\n5. Pay with test card',
    'Card: 4242 4242 4242 4242, 12/28, CVC 123', 'Order confirmation page shows order number; confirmation email is sent', 'Critical', 'Smoke'],
  ['TC-CHK-002', 'Checkout', 'Promo Codes', 'Apply a valid promo code',
    'Promo code SAVE10 is active (10% off)', '1. Proceed to checkout\n2. Enter promo code SAVE10\n3. Click "Apply"',
    'Code: SAVE10, Subtotal: £120.00', 'Discount of £12.00 is applied and order total updates to £108.00 plus delivery', 'High', 'Functional'],
  ['TC-CHK-003', 'Checkout', 'Promo Codes', 'Expired promo code is rejected',
    'Promo code SUMMER23 expired', '1. Enter promo code SUMMER23\n2. Click "Apply"',
    'Code: SUMMER23', 'Message "This code has expired" is shown and no discount is applied', 'Medium', 'Negative'],
  ['TC-CHK-004', 'Checkout', 'Address', 'UK postcode validation on delivery address',
    'Checkout delivery step is open', '1. Enter postcode "ABC 123"\n2. Click "Continue"',
    'Postcode: ABC 123', 'Inline error "Enter a valid UK postcode" is shown; user cannot proceed', 'Medium', 'UI'],
  ['TC-CHK-005', 'Checkout', 'Delivery', 'Delivery options update order total',
    'Cart subtotal below free-delivery threshold', '1. At delivery step select "Next day (£6.99)"',
    'Subtotal: £40.00', 'Order total updates to £46.99 and estimated delivery date is shown', 'Medium', 'Regression'],
  ['TC-PAY-001', 'Payments API', 'Create Payment', 'POST /v2/payments creates a payment intent',
    'Valid API key; order in PENDING status', '1. Send POST /v2/payments with valid order id and amount\n2. Inspect response',
    '{"orderId":"ORD-1001","amount":10800,"currency":"GBP"}', 'HTTP 201; body contains paymentId and status "requires_confirmation"; amount echoed in minor units', 'Critical', 'API'],
  ['TC-PAY-002', 'Payments API', 'Create Payment', 'Payment rejected for negative amount',
    'Valid API key', '1. Send POST /v2/payments with amount -500', '{"orderId":"ORD-1002","amount":-500,"currency":"GBP"}',
    'HTTP 400 with error code "INVALID_AMOUNT"; no payment record created', 'High', 'API'],
  ['TC-PAY-003', 'Payments API', 'Webhooks', 'Payment succeeded webhook updates order status',
    'Payment intent exists for ORD-1001', '1. Trigger payment_succeeded webhook from provider sandbox\n2. GET /v2/orders/ORD-1001',
    'Event: payment_succeeded', 'Order status changes from PENDING to PAID within 10 seconds; webhook is acknowledged with 200', 'Critical', 'Integration'],
  ['TC-PAY-004', 'Payments API', 'Authentication', 'Request without API key is rejected',
    '-', '1. Send POST /v2/payments without Authorization header', '-',
    'HTTP 401 Unauthorized; no stack trace or internal details in the body', 'High', 'API'],
  ['TC-PROF-001', 'User Profile', 'Edit Profile', 'Update profile name and phone number',
    'User is logged in', '1. Open "My account" → "Profile"\n2. Change first name and phone\n3. Save',
    'First name: Amaka\nPhone: 07700 900123', 'Success message shown; new values persist after page refresh', 'Low', 'Functional'],
  ['TC-PROF-002', 'User Profile', 'Order History', 'Order history lists past orders newest first',
    'User has at least 3 past orders', '1. Open "My account" → "Orders"',
    'User: qa.user1', 'Orders are listed newest first with date, number, total and status', 'Medium', 'UI'],
  ['TC-PROF-003', 'User Profile', 'Saved Addresses', 'Legacy address book import (removed in 2.4)',
    'Legacy address book enabled', '1. Open "Import addresses"', '-',
    'Import completes', 'Low', 'Functional', 'Deprecated'],
];

const testCases: TestCase[] = rows.map((r, i) => ({
  id: `tc-${i + 1}`,
  projectId: P,
  caseId: r[0],
  module: r[1],
  feature: r[2],
  scenario: r[3],
  preconditions: r[4],
  steps: r[5],
  testData: r[6],
  expectedResult: r[7],
  priority: r[8],
  type: r[9],
  status: r[10] ?? 'Ready',
  ...(r[1] === 'Checkout' && r[2] === 'Promo Codes' ? { prdId: SAMPLE_PRD_ID } : {}),
  createdAt: CREATED,
  updatedAt: CREATED,
}));

const idOf = (caseId: string) => testCases.find((t) => t.caseId === caseId)!.id;

type ExecRow = [
  caseId: string,
  status: ExecutionStatus,
  date: string,
  tester: string,
  actual: string,
  notes?: string,
];

// Cycle 1 (Dec 1–5) then a regression / retest cycle (Dec 10–15).
const execRows: ExecRow[] = [
  ['TC-AUTH-001', 'Passed', '2026-12-01', 'G. Isaac', 'Redirected to dashboard; header shows "Hi, Amaka"'],
  ['TC-AUTH-002', 'Passed', '2026-12-01', 'G. Isaac', 'Generic error shown, stayed on /login'],
  ['TC-AUTH-003', 'Failed', '2026-12-01', 'G. Isaac', 'Account was not locked after 5 failures; 6th attempt with correct password logged in successfully', 'Checked twice with fresh account'],
  ['TC-AUTH-004', 'Passed', '2026-12-02', 'G. Isaac', 'Email received after ~40 seconds; link worked once then showed "expired"'],
  ['TC-AUTH-005', 'Passed', '2026-12-02', 'G. Isaac', 'Back button shows login page; cookie removed'],
  ['TC-SRCH-001', 'Passed', '2026-12-02', 'T. Okafor', '14 results, relevant items first'],
  ['TC-SRCH-002', 'Passed', '2026-12-02', 'T. Okafor', 'Empty state shown with suggestions'],
  ['TC-SRCH-003', 'Failed', '2026-12-03', 'T. Okafor', 'Brand filter ignored when a price range is also applied — non-Stride products shown', 'Works when brand filter used alone'],
  ['TC-SRCH-004', 'Passed', '2026-12-03', 'T. Okafor', 'Payload rendered as text, no alert'],
  ['TC-CART-001', 'Passed', '2026-12-03', 'G. Isaac', 'Mini-basket shows 1 item, total £64.99'],
  ['TC-CART-002', 'Failed', '2026-12-03', 'G. Isaac', 'Line total shows £194.97 but basket subtotal still shows £64.99 until page refresh'],
  ['TC-CART-003', 'Passed', '2026-12-04', 'G. Isaac', 'Capped at 2 with stock message'],
  ['TC-CHK-001', 'Failed', '2026-12-04', 'T. Okafor', 'Order placed (ORD-88213) but confirmation email never arrived', 'Checked spam folder and mail logs'],
  ['TC-CHK-002', 'Passed', '2026-12-04', 'T. Okafor', '£12.00 discount applied, total £108.00 + delivery'],
  ['TC-CHK-003', 'Failed', '2026-12-04', 'T. Okafor', 'Expired code SUMMER23 accepted and 15% discount applied'],
  ['TC-CHK-004', 'Passed', '2026-12-05', 'T. Okafor', 'Inline postcode error shown'],
  ['TC-PAY-001', 'Passed', '2026-12-05', 'G. Isaac', '201 Created, paymentId returned, status requires_confirmation'],
  ['TC-PAY-002', 'Failed', '2026-12-05', 'G. Isaac', 'HTTP 500 Internal Server Error returned instead of 400; response contains stack trace'],
  ['TC-PAY-003', 'Blocked', '2026-12-05', 'G. Isaac', 'Could not trigger webhook', 'Payment provider sandbox webhook endpoint not configured on STAGING (ticket OPS-412)'],
  // Regression / retest cycle after fixes deployed to STAGING build 2.4.0-rc2
  ['TC-CART-002', 'Passed', '2026-12-10', 'G. Isaac', 'Subtotal now updates immediately with quantity change', 'Retest of BUG-003 on build rc2'],
  ['TC-CHK-001', 'Failed', '2026-12-11', 'T. Okafor', 'Order ORD-90114 placed; confirmation email still not received', 'Retest of BUG-004 on rc2 — still failing'],
  ['TC-AUTH-001', 'Passed', '2026-12-11', 'G. Isaac', 'Regression pass on rc2'],
  ['TC-CART-001', 'Passed', '2026-12-11', 'G. Isaac', 'Regression pass on rc2'],
  ['TC-PAY-004', 'Passed', '2026-12-12', 'G. Isaac', '401 returned with generic message'],
  ['TC-PROF-001', 'Passed', '2026-12-12', 'T. Okafor', 'Values persisted after refresh'],
  ['TC-PROF-002', 'Blocked', '2026-12-12', 'T. Okafor', 'Test user has no order history on rc2 database', 'Waiting for test data refresh (DATA-77)'],
];

const executions: Execution[] = execRows.map((r, i) => ({
  id: `ex-${i + 1}`,
  projectId: P,
  testCaseId: idOf(r[0]),
  status: r[1],
  executedOn: r[2],
  tester: r[3],
  actualResult: r[4],
  notes: r[5] ?? '',
  environmentId: 'env-dev',
  recordedAt: `${r[2]}T${String(9 + (i % 8)).padStart(2, '0')}:00:00.000Z`,
  updatedAt: `${r[2]}T${String(9 + (i % 8)).padStart(2, '0')}:00:00.000Z`,
}));

const execFor = (caseId: string, date: string) =>
  executions.find((e) => e.testCaseId === idOf(caseId) && e.executedOn === date)!.id;

const env = 'STAGING build 2.4.0-rc1, Chrome 131 on Windows 11';
const caseById = (caseId: string) => testCases.find((t) => t.caseId === caseId)!;

function defect(
  n: number,
  caseId: string,
  execDate: string,
  d: Pick<Defect, 'title' | 'description' | 'actualResult' | 'severity' | 'priority' | 'status'> &
    Partial<Defect>,
): Defect {
  const tc = caseById(caseId);
  const ts = `${execDate}T17:00:00.000Z`;
  return {
    id: `df-${n}`,
    projectId: P,
    environmentId: 'env-dev',
    remarks: [],
    ticketUrl: '',
    bugId: `BUG-${String(n).padStart(3, '0')}`,
    module: tc.module,
    preconditions: tc.preconditions,
    stepsToReproduce: tc.steps,
    expectedResult: tc.expectedResult,
    environment: env,
    testCaseId: tc.id,
    executionId: execFor(caseId, execDate),
    createdAt: ts,
    updatedAt: ts,
    ...d,
  };
}

const defects: Defect[] = [
  defect(1, 'TC-AUTH-003', '2026-12-01', {
    title: 'Account is not locked after 5 failed login attempts',
    description: 'Brute-force protection is not enforced. Security risk: unlimited password guessing is possible.',
    actualResult: 'No lockout after 5 failures; correct password accepted on 6th attempt.',
    severity: 'Critical', priority: 'Critical', status: 'In Progress',
  }),
  defect(2, 'TC-SRCH-003', '2026-12-03', {
    title: 'Brand filter ignored when combined with price range filter',
    description: 'Combining filters returns products from all brands within the price range.',
    actualResult: 'Products from brands other than Stride are listed.',
    severity: 'Major', priority: 'Medium', status: 'Open',
  }),
  defect(3, 'TC-CART-002', '2026-12-03', {
    title: 'Basket subtotal does not refresh after quantity change',
    description: 'Line total updates but subtotal is stale until a full page reload.',
    actualResult: 'Subtotal remained £64.99 after changing quantity to 3.',
    severity: 'Major', priority: 'High', status: 'Closed',
    remarks: [{ text: 'Retested on build rc2: subtotal now updates immediately. Closing.', by: 'G. Isaac', at: '2026-12-10T10:00:00.000Z', context: 'Retest passed in Dev' }],
  }),
  defect(4, 'TC-CHK-001', '2026-12-04', {
    title: 'Order confirmation email not sent for guest checkout',
    description: 'Guest orders are created but no confirmation email is dispatched. Reproduced again on rc2 (2026-12-11).',
    actualResult: 'Order ORD-88213 created; no email received, no entry in mail service logs.',
    severity: 'Major', priority: 'High', status: 'Reopened',
  }),
  defect(5, 'TC-CHK-003', '2026-12-04', {
    title: 'Expired promo code SUMMER23 is still accepted',
    description: 'Expiry date is not checked when applying promo codes.',
    actualResult: 'SUMMER23 accepted and 15% discount applied.',
    severity: 'Major', priority: 'High', status: 'Ready for Retest',
  }),
  defect(6, 'TC-PAY-002', '2026-12-05', {
    title: 'Payments API returns 500 with stack trace for negative amount',
    description: 'Input validation missing on amount; unhandled exception leaks internal details.',
    actualResult: 'HTTP 500 with Java stack trace in the response body.',
    severity: 'Critical', priority: 'High', status: 'New',
    ticketUrl: 'https://jira.example.com/browse/SHOP-142',
    environment: 'STAGING API v2 (build 2.4.0-rc1), Postman 11',
  }),
  {
    id: 'df-7',
    projectId: P,
    bugId: 'BUG-007',
    title: 'Footer "Contact us" link has insufficient colour contrast',
    description: 'Found during exploratory testing; not linked to a scripted test case. Contrast ratio 2.9:1 (WCAG AA requires 4.5:1).',
    module: 'User Profile',
    preconditions: '-',
    stepsToReproduce: '1. Open any page\n2. Inspect footer "Contact us" link with a contrast checker',
    expectedResult: 'Text contrast is at least 4.5:1',
    actualResult: 'Contrast ratio is 2.9:1',
    severity: 'Trivial',
    priority: 'Low',
    environment: env,
    environmentId: 'env-dev',
    remarks: [],
    ticketUrl: '',
    status: 'Open',
    createdAt: '2026-12-12T15:00:00.000Z',
    updatedAt: '2026-12-12T15:00:00.000Z',
  },
];

export function sampleData(): AppData {
  // Deep copy so callers can never mutate the shared module-level sample.
  return structuredClone({
    version: 1,
    projects: [project],
    testCases,
    executions,
    defects,
    prds,
  });
}
