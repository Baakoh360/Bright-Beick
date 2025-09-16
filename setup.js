const mongoose = require('mongoose');
const Admin = require('./models/Admin');
require('dotenv').config();

async function setupDatabase() {
  try {
    console.log('🔗 Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/bright-benick', {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });
    console.log('✅ Connected to MongoDB');

    // Check if super admin already exists
    const existingAdmin = await Admin.findOne({ role: 'super_admin' });
    
    if (existingAdmin) {
      console.log('ℹ️  Super admin already exists:', existingAdmin.email);
      return;
    }

    // Create super admin
    console.log('👤 Creating super admin...');
    const superAdmin = new Admin({
      name: 'Super Admin',
      email: process.env.ADMIN_EMAIL || 'admin@brightbenickacademy.com',
      password: process.env.ADMIN_PASSWORD || 'admin123',
      role: 'super_admin',
      permissions: {
        gallery: { create: true, read: true, update: true, delete: true },
        announcements: { create: true, read: true, update: true, delete: true },
        users: { create: true, read: true, update: true, delete: true }
      }
    });

    await superAdmin.save();
    console.log('✅ Super admin created successfully!');
    console.log('📧 Email:', superAdmin.email);
    console.log('🔑 Password:', process.env.ADMIN_PASSWORD || 'admin123');
    console.log('⚠️  Please change the default password after first login!');

  } catch (error) {
    console.error('❌ Setup error:', error.message);
  } finally {
    await mongoose.connection.close();
    console.log('🔌 Database connection closed');
  }
}

// Run setup if this file is executed directly
if (require.main === module) {
  setupDatabase();
}

module.exports = setupDatabase;