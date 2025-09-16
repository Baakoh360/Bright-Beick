const express = require('express');
const router = express.Router();
const Admin = require('../models/Admin');
const Gallery = require('../models/Gallery');
const Announcement = require('../models/Announcement');
const { authenticateToken, requireSuperAdmin, requireRole } = require('../middleware/auth');
const { body, param, query, validationResult } = require('express-validator');

// Validation middleware
const validateRequest = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array()
    });
  }
  next();
};

// @route   GET /api/admin/dashboard
// @desc    Get admin dashboard statistics
// @access  Private (Admin)
router.get('/dashboard', authenticateToken, async (req, res) => {
  try {
    // Get statistics
    const [
      totalGalleryItems,
      activeGalleryItems,
      totalAnnouncements,
      activeAnnouncements,
      totalAdmins,
      recentGalleryItems,
      recentAnnouncements
    ] = await Promise.all([
      Gallery.countDocuments(),
      Gallery.countDocuments({ isActive: true }),
      Announcement.countDocuments(),
      Announcement.countDocuments({ isActive: true }),
      Admin.countDocuments({ isActive: true }),
      Gallery.find({ isActive: true })
        .populate('uploadedBy', 'name email')
        .sort({ createdAt: -1 })
        .limit(5),
      Announcement.find({ isActive: true })
        .populate('createdBy', 'name email')
        .sort({ createdAt: -1 })
        .limit(5)
    ]);

    // Get gallery items by category
    const galleryByCategory = await Gallery.aggregate([
      { $match: { isActive: true } },
      { $group: { _id: '$category', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]);

    // Get announcements by category
    const announcementsByCategory = await Announcement.aggregate([
      { $match: { isActive: true } },
      { $group: { _id: '$category', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]);

    // Get monthly statistics for the last 6 months
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

    const monthlyGallery = await Gallery.aggregate([
      { $match: { createdAt: { $gte: sixMonthsAgo } } },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          count: { $sum: 1 }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    const monthlyAnnouncements = await Announcement.aggregate([
      { $match: { createdAt: { $gte: sixMonthsAgo } } },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          count: { $sum: 1 }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    res.json({
      success: true,
      data: {
        statistics: {
          gallery: {
            total: totalGalleryItems,
            active: activeGalleryItems,
            inactive: totalGalleryItems - activeGalleryItems
          },
          announcements: {
            total: totalAnnouncements,
            active: activeAnnouncements,
            inactive: totalAnnouncements - activeAnnouncements
          },
          admins: {
            total: totalAdmins
          }
        },
        recent: {
          gallery: recentGalleryItems,
          announcements: recentAnnouncements
        },
        charts: {
          galleryByCategory,
          announcementsByCategory,
          monthlyGallery,
          monthlyAnnouncements
        }
      }
    });
  } catch (error) {
    console.error('Dashboard fetch error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch dashboard data'
    });
  }
});

// @route   GET /api/admin/gallery
// @desc    Get all gallery items for admin (including inactive)
// @access  Private (Admin)
router.get('/gallery', [
  authenticateToken,
  query('category').optional().isIn(['academic', 'sports', 'events', 'facilities', 'students', 'staff', 'other']),
  query('isActive').optional().isBoolean(),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('page').optional().isInt({ min: 1 }),
  query('search').optional().isLength({ min: 1, max: 100 })
], validateRequest, async (req, res) => {
  try {
    const { category, isActive, limit = 20, page = 1, search } = req.query;
    
    // Build query
    let query = {};
    
    if (category) {
      query.category = category;
    }
    
    if (isActive !== undefined) {
      query.isActive = isActive === 'true';
    }
    
    if (search) {
      query.$or = [
        { title: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } },
        { tags: { $in: [new RegExp(search, 'i')] } }
      ];
    }
    
    // Calculate pagination
    const skip = (page - 1) * limit;
    
    // Get gallery items
    const galleryItems = await Gallery.find(query)
      .populate('uploadedBy', 'name email')
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip(skip);
    
    // Get total count for pagination
    const total = await Gallery.countDocuments(query);
    
    res.json({
      success: true,
      data: galleryItems,
      pagination: {
        current: parseInt(page),
        pages: Math.ceil(total / limit),
        total: total,
        limit: parseInt(limit)
      }
    });
  } catch (error) {
    console.error('Admin gallery fetch error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch gallery items'
    });
  }
});

// @route   GET /api/admin/announcements
// @desc    Get all announcements for admin (including inactive)
// @access  Private (Admin)
router.get('/announcements', [
  authenticateToken,
  query('category').optional().isIn(['general', 'academic', 'sports', 'events', 'emergency', 'maintenance']),
  query('priority').optional().isIn(['low', 'medium', 'high']),
  query('isActive').optional().isBoolean(),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('page').optional().isInt({ min: 1 }),
  query('search').optional().isLength({ min: 1, max: 100 })
], validateRequest, async (req, res) => {
  try {
    const { category, priority, isActive, limit = 20, page = 1, search } = req.query;
    
    // Build query
    let query = {};
    
    if (category) {
      query.category = category;
    }
    
    if (priority) {
      query.priority = priority;
    }
    
    if (isActive !== undefined) {
      query.isActive = isActive === 'true';
    }
    
    if (search) {
      query.$or = [
        { title: { $regex: search, $options: 'i' } },
        { content: { $regex: search, $options: 'i' } },
        { tags: { $in: [new RegExp(search, 'i')] } }
      ];
    }
    
    // Calculate pagination
    const skip = (page - 1) * limit;
    
    // Get announcements
    const announcements = await Announcement.find(query)
      .populate('createdBy', 'name email')
      .sort({ isPinned: -1, createdAt: -1 })
      .limit(parseInt(limit))
      .skip(skip);
    
    // Get total count for pagination
    const total = await Announcement.countDocuments(query);
    
    res.json({
      success: true,
      data: announcements,
      pagination: {
        current: parseInt(page),
        pages: Math.ceil(total / limit),
        total: total,
        limit: parseInt(limit)
      }
    });
  } catch (error) {
    console.error('Admin announcements fetch error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch announcements'
    });
  }
});

// @route   GET /api/admin/users
// @desc    Get all admin users
// @access  Private (Super Admin)
router.get('/users', [
  authenticateToken,
  requireSuperAdmin,
  query('role').optional().isIn(['super_admin', 'admin', 'moderator']),
  query('isActive').optional().isBoolean(),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('page').optional().isInt({ min: 1 })
], validateRequest, async (req, res) => {
  try {
    const { role, isActive, limit = 20, page = 1 } = req.query;
    
    // Build query
    let query = {};
    
    if (role) {
      query.role = role;
    }
    
    if (isActive !== undefined) {
      query.isActive = isActive === 'true';
    }
    
    // Calculate pagination
    const skip = (page - 1) * limit;
    
    // Get admin users
    const admins = await Admin.find(query)
      .select('-password')
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip(skip);
    
    // Get total count for pagination
    const total = await Admin.countDocuments(query);
    
    res.json({
      success: true,
      data: admins,
      pagination: {
        current: parseInt(page),
        pages: Math.ceil(total / limit),
        total: total,
        limit: parseInt(limit)
      }
    });
  } catch (error) {
    console.error('Admin users fetch error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch admin users'
    });
  }
});

// @route   POST /api/admin/users
// @desc    Create new admin user
// @access  Private (Super Admin)
router.post('/users', [
  authenticateToken,
  requireSuperAdmin,
  body('name').trim().isLength({ min: 1, max: 100 }).withMessage('Name is required and must be less than 100 characters'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters long'),
  body('role').optional().isIn(['admin', 'moderator']).withMessage('Role must be admin or moderator'),
  body('permissions').optional().isObject().withMessage('Permissions must be an object')
], validateRequest, async (req, res) => {
  try {
    const { name, email, password, role = 'admin', permissions } = req.body;
    
    // Check if admin already exists
    const existingAdmin = await Admin.findByEmail(email);
    if (existingAdmin) {
      return res.status(400).json({
        success: false,
        message: 'Admin with this email already exists'
      });
    }
    
    // Create new admin
    const admin = new Admin({
      name,
      email,
      password,
      role,
      permissions: permissions || {
        gallery: { create: true, read: true, update: true, delete: false },
        announcements: { create: true, read: true, update: true, delete: false },
        users: { create: false, read: false, update: false, delete: false }
      }
    });
    
    await admin.save();
    
    // Remove password from response
    const adminResponse = admin.toObject();
    delete adminResponse.password;
    
    res.status(201).json({
      success: true,
      message: 'Admin user created successfully',
      data: adminResponse
    });
  } catch (error) {
    console.error('Admin user creation error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create admin user'
    });
  }
});

// @route   PUT /api/admin/users/:id
// @desc    Update admin user
// @access  Private (Super Admin)
router.put('/users/:id', [
  authenticateToken,
  requireSuperAdmin,
  param('id').isMongoId(),
  body('name').optional().trim().isLength({ min: 1, max: 100 }).withMessage('Name must be less than 100 characters'),
  body('email').optional().isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('role').optional().isIn(['admin', 'moderator']).withMessage('Role must be admin or moderator'),
  body('isActive').optional().isBoolean().withMessage('isActive must be a boolean'),
  body('permissions').optional().isObject().withMessage('Permissions must be an object')
], validateRequest, async (req, res) => {
  try {
    const { name, email, role, isActive, permissions } = req.body;
    
    const admin = await Admin.findById(req.params.id);
    if (!admin) {
      return res.status(404).json({
        success: false,
        message: 'Admin user not found'
      });
    }
    
    // Check if email is being changed and if it already exists
    if (email && email !== admin.email) {
      const existingAdmin = await Admin.findByEmail(email);
      if (existingAdmin) {
        return res.status(400).json({
          success: false,
          message: 'Admin with this email already exists'
        });
      }
    }
    
    // Update fields
    if (name !== undefined) admin.name = name;
    if (email !== undefined) admin.email = email;
    if (role !== undefined) admin.role = role;
    if (isActive !== undefined) admin.isActive = isActive;
    if (permissions !== undefined) admin.permissions = permissions;
    
    await admin.save();
    
    // Remove password from response
    const adminResponse = admin.toObject();
    delete adminResponse.password;
    
    res.json({
      success: true,
      message: 'Admin user updated successfully',
      data: adminResponse
    });
  } catch (error) {
    console.error('Admin user update error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update admin user'
    });
  }
});

// @route   DELETE /api/admin/users/:id
// @desc    Delete admin user
// @access  Private (Super Admin)
router.delete('/users/:id', [
  authenticateToken,
  requireSuperAdmin,
  param('id').isMongoId()
], validateRequest, async (req, res) => {
  try {
    const admin = await Admin.findById(req.params.id);
    if (!admin) {
      return res.status(404).json({
        success: false,
        message: 'Admin user not found'
      });
    }
    
    // Prevent deleting self
    if (admin._id.toString() === req.admin._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete your own account'
      });
    }
    
    await Admin.findByIdAndDelete(req.params.id);
    
    res.json({
      success: true,
      message: 'Admin user deleted successfully'
    });
  } catch (error) {
    console.error('Admin user deletion error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete admin user'
    });
  }
});

// @route   GET /api/admin/profile
// @desc    Get current admin profile
// @access  Private (Admin)
router.get('/profile', authenticateToken, async (req, res) => {
  try {
    const admin = await Admin.findById(req.admin._id).select('-password');
    
    res.json({
      success: true,
      data: admin
    });
  } catch (error) {
    console.error('Profile fetch error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch profile'
    });
  }
});

// @route   PUT /api/admin/profile
// @desc    Update current admin profile
// @access  Private (Admin)
router.put('/profile', [
  authenticateToken,
  body('name').optional().trim().isLength({ min: 1, max: 100 }).withMessage('Name must be less than 100 characters'),
  body('profile.avatar').optional().isURL().withMessage('Avatar must be a valid URL'),
  body('profile.phone').optional().isMobilePhone().withMessage('Phone must be a valid phone number'),
  body('profile.department').optional().trim().isLength({ max: 100 }).withMessage('Department must be less than 100 characters'),
  body('profile.bio').optional().trim().isLength({ max: 500 }).withMessage('Bio must be less than 500 characters'),
  body('preferences.notifications.email').optional().isBoolean().withMessage('Email notifications must be a boolean'),
  body('preferences.notifications.push').optional().isBoolean().withMessage('Push notifications must be a boolean'),
  body('preferences.theme').optional().isIn(['light', 'dark']).withMessage('Theme must be light or dark')
], validateRequest, async (req, res) => {
  try {
    const { name, profile, preferences } = req.body;
    
    const admin = await Admin.findById(req.admin._id);
    
    // Update fields
    if (name !== undefined) admin.name = name;
    if (profile !== undefined) {
      admin.profile = { ...admin.profile, ...profile };
    }
    if (preferences !== undefined) {
      admin.preferences = { ...admin.preferences, ...preferences };
    }
    
    await admin.save();
    
    // Remove password from response
    const adminResponse = admin.toObject();
    delete adminResponse.password;
    
    res.json({
      success: true,
      message: 'Profile updated successfully',
      data: adminResponse
    });
  } catch (error) {
    console.error('Profile update error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update profile'
    });
  }
});

module.exports = router;