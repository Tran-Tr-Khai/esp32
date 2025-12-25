# Secondary Authentication Setup Guide

This guide explains how to set up and use the secondary authentication feature for sensitive areas like the CMS.

## Overview

The secondary authentication system adds an extra layer of security for sensitive features. Even when users are logged in, they must provide a secondary password to access protected areas.

## Features

- **Two-Factor Protection**: Requires a second password verification
- **Session-Based**: Authentication is cached for 1 hour after successful verification
- **User-Friendly**: Modal dialog for password entry
- **Secure**: Passwords are bcrypt-hashed and verified server-side
- **Automatic Expiry**: Secondary authentication expires after 1 hour

## Setup Instructions

### 1. Database Setup

Run the SQL script to add the `secondary_password` column to your account table:

```sql
-- From SQL Server Management Studio or Azure Data Studio
-- Run the file: sql/add_secondary_password.sql
```

Or manually execute:

```sql
ALTER TABLE account
ADD secondary_password NVARCHAR(255) NULL;
```

### 2. Set Secondary Passwords for Users

You need to hash passwords using bcrypt before storing them. Use the provided Node.js script:

```bash
node scripts/set_secondary_password.js <username> <password>
```

Or use the example script below to hash passwords in your Node.js environment.

### 3. Update Application

The application files have already been updated with:
- Backend API endpoints for verification
- Middleware for route protection
- Frontend modal and JavaScript handlers
- CSS styling for the authentication dialog

### 4. Restart the Application

```bash
pm2 restart all
# or
npm start
```

## Usage

### For End Users

1. Log in normally to your account
2. Click on the "Daily Records" (CMS) menu item
3. A password prompt will appear
4. Enter your secondary password
5. If correct, you'll be granted access for 1 hour
6. After 1 hour, you'll need to re-authenticate

### For Administrators

To set a secondary password for a user:

```javascript
// Example: Using bcrypt to hash a password
import bcrypt from 'bcrypt';

const password = 'your-secure-password';
const hashedPassword = await bcrypt.hash(password, 10);

// Then update the database
UPDATE account 
SET secondary_password = 'hashed-password-here'
WHERE username = 'username';
```

## API Endpoints

### POST /account/verify-secondary-password

Verifies the secondary password.

**Request:**
```json
{
  "password": "secondary-password"
}
```

**Response (Success):**
```json
{
  "success": true,
  "message": "Secondary authentication successful"
}
```

**Response (Error):**
```json
{
  "success": false,
  "message": "Invalid password"
}
```

### GET /account/check-secondary-auth

Checks if secondary authentication is still valid.

**Response:**
```json
{
  "authenticated": true,
  "expiresIn": 3234567  // milliseconds remaining
}
```

## Security Features

1. **Password Hashing**: All secondary passwords are bcrypt-hashed (10 rounds)
2. **Session Storage**: Authentication state stored in server-side sessions
3. **Time-Limited**: Access expires after 1 hour
4. **User-Specific**: Each verification is tied to the logged-in user
5. **No Token in URL**: Authentication doesn't expose tokens in URLs

## Customization

### Change Authentication Duration

Edit the duration in both files:

**routes/account/index.route.js** and **middlewares/middleware.js**:
```javascript
const ONE_HOUR = 60 * 60 * 1000; // Change to desired duration in milliseconds
```

### Add More Protected Routes

Apply the middleware to any route:

```javascript
import { authenticate, requireSecondaryAuth } from './middlewares/middleware.js';

router.use('/sensitive-route', authenticate, requireSecondaryAuth);
```

### Customize Modal Appearance

Edit the CSS file: `public/css/secondary_auth.css`

## Troubleshooting

### "Secondary authentication not configured"

This means the user doesn't have a `secondary_password` set in the database. Set one using the script or SQL update.

### Authentication Keeps Expiring

Check your session configuration in `middlewares/middleware.js`. Ensure sessions are persisting correctly.

### Modal Not Appearing

1. Check browser console for JavaScript errors
2. Verify `secondary_auth.js` and `secondary_auth.css` are loaded
3. Ensure you're logged in (the script only loads for authenticated users)

### Password Verification Fails

1. Ensure the password is bcrypt-hashed in the database
2. Verify the hash was generated with the same bcrypt version
3. Check the password doesn't have extra whitespace

## Script to Set Secondary Password

Create `scripts/set_secondary_password.js`:

```javascript
import bcrypt from 'bcrypt';
import { getConnection } from '../db.js';

const username = process.argv[2];
const password = process.argv[3];

if (!username || !password) {
    console.error('Usage: node set_secondary_password.js <username> <password>');
    process.exit(1);
}

async function setSecondaryPassword() {
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const pool = await getConnection();
        
        await pool.request().query(`
            UPDATE account 
            SET secondary_password = '${hashedPassword}'
            WHERE username = '${username}'
        `);
        
        console.log(`Secondary password set for user: ${username}`);
        process.exit(0);
    } catch (error) {
        console.error('Error:', error);
        process.exit(1);
    }
}

setSecondaryPassword();
```

Run with:
```bash
node scripts/set_secondary_password.js admin MySecurePassword123
```

## Best Practices

1. **Use Strong Secondary Passwords**: Different from the main login password
2. **Regular Updates**: Change secondary passwords periodically
3. **Limit Access**: Only grant secondary passwords to users who need them
4. **Monitor Usage**: Log secondary authentication attempts for security auditing
5. **Backup Codes**: Consider implementing backup codes for password recovery

## Future Enhancements

Possible improvements to consider:

- [ ] Add rate limiting for failed attempts
- [ ] Email notifications on successful secondary auth
- [ ] Admin dashboard to manage secondary passwords
- [ ] Support for 2FA tokens (TOTP) instead of passwords
- [ ] Audit log for secondary authentication events
- [ ] Password strength requirements
- [ ] Self-service secondary password reset

## Support

For issues or questions, contact your system administrator.
