# FlowLedger-Ω Enterprise Edition

Status: [PROTOTYPE] — build verified; end-to-end cross-device operation not yet verified.

**FlowLedger records custody from intake through dispatch and receipt, with company-scoped evidence and role-based access.**

## 🚀 Features

### Core Functionality
- ✅ **Photo Capture System** - Real camera capture for custody evidence
- ✅ **Shipment Monitor** - In-transit status, departure time and ETA (no GPS tracking)
- ✅ **Analytics Dashboard** - Performance metrics, KPIs, and transporter scoring
- ✅ **Incident Tracking** - Damage, loss, and mismatch reporting
- ✅ **Multi-Role Access** - Storekeeper, Dispatcher, Driver, Receiver, Manager

### Enterprise Features
- ✅ **Subscription Configuration** - Tier definitions only; billing is not connected
- ✅ **Error Boundaries** - Graceful error handling
- ✅ **Input Validation** - Security-first data validation
- ✅ **Supabase Auth** - Email/password sessions with company profiles
- ✅ **Error Logging** - Comprehensive debugging tools
- ✅ **Explicit Sign-out** - Supabase session logout
- ✅ **In-Session Notifications** - Operational messages during the current session
- ✅ **PDF Export** - Reports and timelines

## 📋 System Requirements

- **Node.js**: v14.0.0 or higher
- **npm**: v6.0.0 or higher
- **Browser Support**: Chrome, Firefox, Safari, Edge (latest versions)
- **RAM**: Minimum 2GB
- **Disk Space**: Minimum 500MB

## 🛠️ Installation

### Step 1: Clone Repository
```bash
git clone https://github.com/Todd366/Bstm-flowledger.git
cd Bstm-flowledger
```

### Step 2: Install Dependencies
```bash
npm install
```

### Step 3: Setup Environment Variables
Create a local environment file named `.env.local`:

Edit `.env` with your configuration:
```
REACT_APP_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
REACT_APP_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

### Step 4: Start Development Server
```bash
npm start
```

Application will open at `http://localhost:3000`

### Step 5: Production Build
```bash
npm run build
```

## 🔐 Access Credentials

### Authentication

FlowLedger uses Supabase Auth email/password sign-in. Access requires an active company role in `public.fl_profiles`. Demo PINs and client-side master-key access are disabled.

## 📁 Project Structure

```
src/
├── App.js                    # Main application component
├── config.js                 # Configuration & subscription tiers
├── index.js                  # React entry point
├── index.css                 # Tailwind styles
├── utils/
│   ├── helpers.js           # Validation, storage, error handling
│   └── auth.js              # Authentication & subscription services
├── components/              # Reusable components (expandable)
└── assets/                  # Images, icons (expandable)

public/
└── index.html              # HTML template

package.json                 # Dependencies & scripts
.env.example                 # Environment template
```

## 🔧 Configuration

### Subscription Tiers

```javascript
// Edit src/config.js

SUBSCRIPTION_TIERS: {
  STARTUP: {
    price: 299,
    users: 5,
    features: ['basic_tracking', 'photo_capture']
  },
  PROFESSIONAL: {
    price: 799,
    users: 25,
    features: ['basic_tracking', 'photo_capture', 'analytics', 'live_map']
  },
  ENTERPRISE: {
    price: 'custom',
    users: 999,
    features: ['all']
  }
}
```

### Feature Flags

```javascript
// src/config.js

FEATURES: {
  ENABLE_DEMO: true,
  ENABLE_ANALYTICS: true,
  ENABLE_PDF_EXPORT: true,
  ENABLE_REAL_CAMERA: true,
  ENABLE_NOTIFICATIONS: true,
  ENABLE_INCIDENT_TRACKING: true
}
```

## 🎯 Usage Guide

### For Storekeepers
1. Sign in with your assigned FlowLedger account
2. Click "New Intake"
3. Capture supplier document photo
4. Enter product details
5. Capture items photo
6. Submit batch

### For Managers
1. Sign in with your assigned email and password
2. View Analytics Dashboard
3. Monitor Live Tracking
4. Review Incidents
5. Check Notifications

## 🐛 Debugging

### View Error Logs
The application displays operational database sync errors in the signed-in interface. Do not clear browser storage to troubleshoot company records; operational records are held in Supabase.

### Enable Debug Mode
```javascript
// In src/utils/helpers.js:
ErrorHandler.log('DEBUG', 'Your message here')
```

## Data and evidence

Operational records load from and save to Supabase:
- `fl_batches`, `fl_dispatches`, `fl_incidents`, and `fl_receipts`
- Company-scoped Row Level Security and role-specific write policies
- Private `flowledger-evidence` storage for intake, dispatch, receipt and signature images
- Receiver signatures are captured on the touchscreen and stored as private evidence
- The interface reports server save failures instead of showing a successful save

Required Vercel environment variables:
- `REACT_APP_SUPABASE_URL`
- `REACT_APP_SUPABASE_ANON_KEY` (Supabase publishable key)

A user must exist in Supabase Auth and have a matching `public.fl_profiles` row linked to a company. Company and staff provisioning is an administrator task; the application does not create privileged accounts automatically.

## Release status

This branch adds the server persistence layer and role-scoped workflows. It still requires a provisioned test company with one account for each role, a full multi-device workflow test, a backup-and-restore test, legal review of terms/privacy, and production deployment verification. Do not treat a passing build as operational verification.

## 🔒 Security Best Practices

- ✅ Input validation on all forms
- ✅ Error boundary to prevent crashes
- ✅ Secure localStorage (JSON stringification)
- ✅ Explicit Supabase sign-out
- ✅ Email verification gate
- ✅ Role-based access control
- ✅ Data encryption ready (add bcrypt for production)

## 📱 Mobile Optimization

- ✅ Responsive design (mobile-first)
- ✅ Camera optimized for phones
- ✅ Touch-friendly buttons
- ✅ Viewport meta tags configured

## 🚀 Deployment

### Vercel (Recommended)
```bash
npm install -g vercel
vercel
```

### GitHub Pages
```bash
npm run build
# Update package.json: "homepage": "https://username.github.io/Bstm-flowledger"
# Push build/ to gh-pages branch
```

### Docker
```dockerfile
FROM node:16
WORKDIR /app
COPY package.json .
RUN npm install
COPY . .
RUN npm run build
EXPOSE 3000
CMD ["npm", "start"]
```

## 🛠️ Troubleshooting

| Issue | Solution |
|-------|----------|
| Camera not working | Check browser permissions, use HTTPS |
| Data not persisting | Check the in-app sync error and Supabase policies |
| Slow performance | Clear localStorage, disable unnecessary features |
| Login fails | Confirm the Auth user has an active `fl_profiles` company role |

## 📞 Support & Contact

- **Email**: bstm366@gmail.com
- **Phone**: +267 78 355 551
- **GitHub**: Todd366/Bstm-flowledger

## 📄 License

Proprietary - BSTM Systems © 2024-2026

## 🤝 Contributing

1. Fork repository
2. Create feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit changes (`git commit -m 'Add AmazingFeature'`)
4. Push to branch (`git push origin feature/AmazingFeature`)
5. Open Pull Request

## 🗺️ Roadmap

- [ ] Backend API (Node.js + PostgreSQL)
- [ ] Real GPS tracking integration
- [ ] Machine learning anomaly detection
- [ ] WhatsApp notifications
- [ ] Multi-language support
- [ ] Dark mode
- [ ] Mobile app (React Native)
- [ ] Advanced reporting
- [ ] Payment gateway integration
- [ ] Two-factor authentication

## 📊 Version History

### v2.0.0 - Enterprise Edition (2026-06-02)
- ✨ Complete rebuild with error boundaries
- ✨ Fixed PhotoCapture component memory leaks
- ✨ Added comprehensive validation system
- ✨ Implemented subscription tier management
- ✨ Added error logging and debugging
- ✨ Improved UI/UX across all views
- 🐛 Fixed localStorage data corruption
- 🐛 Fixed state management issues

### v1.0.0 - Initial Release
- Initial demo version with core features

---

**Last Updated**: December 30, 2026  
**Maintainer**: BSTM Ecosystem
