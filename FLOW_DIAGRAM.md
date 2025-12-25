# Secondary Authentication Flow Diagram

## Complete Authentication Flow

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         APPLICATION START                                │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                      USER VISITS APPLICATION                             │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
                        ┌───────────────────────┐
                        │   Is user logged in?  │
                        └───────────────────────┘
                          │                   │
                         NO                  YES
                          │                   │
                          ▼                   ▼
              ┌─────────────────┐    ┌──────────────────┐
              │  Redirect to    │    │ Show Dashboard   │
              │  Login Page     │    │ with CMS Link    │
              └─────────────────┘    └──────────────────┘
                          │                   │
                          ▼                   │
              ┌─────────────────┐            │
              │  Enter Username │            │
              │  and Password   │            │
              └─────────────────┘            │
                          │                   │
                          ▼                   │
              ┌─────────────────┐            │
              │  Primary Auth   │            │
              │  Successful     │            │
              └─────────────────┘            │
                          │                   │
                          └─────────┬─────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                       USER CLICKS CMS LINK                               │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
                        ┌───────────────────────┐
                        │  JavaScript Intercepts│
                        │  Click Event          │
                        └───────────────────────┘
                                    │
                                    ▼
                        ┌───────────────────────┐
                        │  Check Secondary Auth │
                        │  Status (API call)    │
                        └───────────────────────┘
                                    │
                    ┌───────────────┴───────────────┐
                    │                               │
         Is authenticated?                Is authenticated?
         (within 1 hour)                  (expired/not set)
                    │                               │
                   YES                             NO
                    │                               │
                    ▼                               ▼
        ┌─────────────────────┐      ┌──────────────────────────┐
        │  Allow Direct Access│      │  Show Password Modal     │
        │  to CMS             │      │                          │
        └─────────────────────┘      └──────────────────────────┘
                    │                               │
                    │                               ▼
                    │                  ┌─────────────────────────┐
                    │                  │  User Enters Password   │
                    │                  └─────────────────────────┘
                    │                               │
                    │                               ▼
                    │                  ┌─────────────────────────┐
                    │                  │  POST to Backend API    │
                    │                  │  /verify-secondary-     │
                    │                  │  password               │
                    │                  └─────────────────────────┘
                    │                               │
                    │               ┌───────────────┴───────────────┐
                    │               │                               │
                    │          Password Correct?              Password Wrong?
                    │               │                               │
                    │              YES                             NO
                    │               │                               │
                    │               ▼                               ▼
                    │   ┌──────────────────────┐     ┌──────────────────────┐
                    │   │ Store in Session:    │     │  Show Error Message  │
                    │   │ - verified: true     │     │  "Invalid password"  │
                    │   │ - timestamp: now     │     └──────────────────────┘
                    │   │ - userId: user.id    │                  │
                    │   └──────────────────────┘                  │
                    │               │                               │
                    │               ▼                               ▼
                    │   ┌──────────────────────┐     ┌──────────────────────┐
                    │   │  Close Modal         │     │  Keep Modal Open     │
                    │   └──────────────────────┘     │  Clear Input Field   │
                    │               │                 └──────────────────────┘
                    └───────────────┴────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    REDIRECT TO CMS PAGE                                  │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
                        ┌───────────────────────┐
                        │  Server Middleware    │
                        │  Checks Session       │
                        └───────────────────────┘
                                    │
                    ┌───────────────┴───────────────┐
                    │                               │
         Session Valid?                    Session Invalid?
         (< 1 hour old)                    (> 1 hour or missing)
                    │                               │
                   YES                             NO
                    │                               │
                    ▼                               ▼
        ┌─────────────────────┐      ┌──────────────────────────┐
        │  Render CMS Page    │      │  Return 403 Forbidden    │
        │  (Success!)         │      │  "Secondary auth needed" │
        └─────────────────────┘      └──────────────────────────┘
                    │                               │
                    ▼                               │
┌─────────────────────────────────────────────────┐│
│         USER ACCESSES CMS FEATURES              ││
│         (Valid for 1 hour)                      ││
└─────────────────────────────────────────────────┘│
                    │                               │
                    ▼                               │
        After 1 hour, cycle repeats ────────────────┘
```

## Component Interactions

```
┌──────────────┐         ┌──────────────┐         ┌──────────────┐
│   Browser    │         │   Backend    │         │   Database   │
│   (Client)   │         │   (Server)   │         │   (SQL)      │
└──────┬───────┘         └──────┬───────┘         └──────┬───────┘
       │                        │                        │
       │  Click CMS Link        │                        │
       │───────────────────────▶│                        │
       │                        │                        │
       │  GET /account/check-   │                        │
       │  secondary-auth        │                        │
       │───────────────────────▶│                        │
       │                        │                        │
       │                        │  Check Session         │
       │                        │  (in memory)           │
       │                        │                        │
       │  Response:             │                        │
       │  {authenticated:false} │                        │
       │◀───────────────────────│                        │
       │                        │                        │
       │  Show Modal            │                        │
       │  User enters password  │                        │
       │                        │                        │
       │  POST /account/verify- │                        │
       │  secondary-password    │                        │
       │  {password: "xxx"}     │                        │
       │───────────────────────▶│                        │
       │                        │                        │
       │                        │  SELECT * FROM account │
       │                        │  WHERE id = ?          │
       │                        │───────────────────────▶│
       │                        │                        │
       │                        │  Return user with      │
       │                        │  secondary_password    │
       │                        │◀───────────────────────│
       │                        │                        │
       │                        │  bcrypt.compare()      │
       │                        │  (verify password)     │
       │                        │                        │
       │                        │  Store in session:     │
       │                        │  secondaryAuth: {...}  │
       │                        │                        │
       │  Response:             │                        │
       │  {success: true}       │                        │
       │◀───────────────────────│                        │
       │                        │                        │
       │  Redirect to /cms      │                        │
       │───────────────────────▶│                        │
       │                        │                        │
       │                        │  Middleware checks     │
       │                        │  req.session.          │
       │                        │  secondaryAuth         │
       │                        │                        │
       │  Render CMS page       │                        │
       │◀───────────────────────│                        │
       │                        │                        │
```

## Session State Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                        SESSION OBJECT                           │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  session: {                                                     │
│    user: {                    ← Primary Authentication          │
│      id: 1,                                                     │
│      username: "admin",                                         │
│      role: "ADMIN",                                             │
│      display_name: "Admin"                                      │
│    },                                                           │
│                                                                 │
│    secondaryAuth: {           ← Secondary Authentication        │
│      verified: true,                                            │
│      timestamp: 1640400000000,  // Unix timestamp              │
│      userId: 1                  // Must match session.user.id  │
│    }                                                            │
│  }                                                              │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘

State Transitions:

[Initial State]
  session.user = null
  session.secondaryAuth = undefined
                │
                │ User logs in
                ▼
[Primary Auth Only]
  session.user = {id, username, role, display_name}
  session.secondaryAuth = undefined
                │
                │ Secondary password verified
                ▼
[Fully Authenticated]
  session.user = {id, username, role, display_name}
  session.secondaryAuth = {verified: true, timestamp, userId}
                │
                │ 1 hour passes
                ▼
[Secondary Auth Expired]
  session.user = {id, username, role, display_name}
  session.secondaryAuth = {verified: true, timestamp: OLD, userId}
  (Treated as invalid due to timestamp check)
                │
                │ User logs out
                ▼
[Initial State]
  session destroyed
```

## Password Verification Flow

```
┌────────────────────────────────────────────────────────────────┐
│           PASSWORD STORAGE & VERIFICATION                      │
└────────────────────────────────────────────────────────────────┘

Setting Password:
  User provides: "MySecurePass123"
           │
           ▼
  bcrypt.hash(password, 10)
           │
           ▼
  "$2b$10$N9qo8uLOickgx2ZMRZoMye..."
           │
           ▼
  Store in database
  (account.secondary_password column)

Verifying Password:
  User provides: "MySecurePass123"
           │
           ▼
  Fetch hashed password from database
  "$2b$10$N9qo8uLOickgx2ZMRZoMye..."
           │
           ▼
  bcrypt.compare(userInput, hashedFromDB)
           │
       ┌───┴───┐
       │       │
      YES     NO
       │       │
    GRANT   DENY
    ACCESS  ACCESS
```

## Security Layers

```
┌─────────────────────────────────────────────────────────────────┐
│                         SECURITY LAYERS                         │
└─────────────────────────────────────────────────────────────────┘

Layer 1: Primary Authentication
  ✓ Username/Password check
  ✓ JWT Token generation
  ✓ Session storage
  ✓ Role-based access control

                    │
                    ▼

Layer 2: Secondary Authentication (for sensitive features)
  ✓ Additional password verification
  ✓ Time-limited access (1 hour)
  ✓ Session-based storage
  ✓ User-specific verification

                    │
                    ▼

Layer 3: Middleware Protection
  ✓ Server-side validation
  ✓ Route-level protection
  ✓ API endpoint protection
  ✓ Session verification

                    │
                    ▼

           ACCESS GRANTED
```

## Error Handling Flow

```
┌────────────────────────────────────────────────────────────────┐
│                      ERROR SCENARIOS                           │
└────────────────────────────────────────────────────────────────┘

User Not Logged In
  ├─▶ Primary middleware redirects to login
  └─▶ Never reaches secondary auth

No Secondary Password Set
  ├─▶ Backend returns 403
  ├─▶ Message: "Secondary authentication not configured"
  └─▶ Admin must set password for user

Wrong Password Entered
  ├─▶ Backend returns 401
  ├─▶ Password field cleared
  ├─▶ Error message displayed
  └─▶ Modal stays open for retry

Session Expired (> 1 hour)
  ├─▶ Middleware detects expired timestamp
  ├─▶ Returns 403
  ├─▶ Frontend shows password modal
  └─▶ User re-authenticates

Network Error
  ├─▶ Fetch fails
  ├─▶ Error message displayed
  ├─▶ User can retry
  └─▶ Modal stays open

Database Error
  ├─▶ Backend catches exception
  ├─▶ Returns 500
  ├─▶ Generic error message
  └─▶ Error logged server-side
```

---

**Note:** This diagram represents the complete flow of the secondary authentication system. For implementation details, see IMPLEMENTATION_SUMMARY.md
