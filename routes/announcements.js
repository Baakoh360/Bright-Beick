const express = require('express');
const router = express.Router();
const Announcement = require('../models/Announcement');
const { authenticateToken, requirePermission, optionalAuth } = require('../middleware/auth');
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

// @route   GET /api/announcements
// @desc    Get all active announcements
// @access  Public
router.get('/', [
  query('category').optional().isIn(['general', 'academic', 'sports', 'events', 'emergency', 'maintenance']),
  query('priority').optional().isIn(['low', 'medium', 'high']),
  query('targetAudience').optional().isIn(['all', 'students', 'parents', 'staff', 'community']),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('page').optional().isInt({ min: 1 }),
  query('search').optional().isLength({ min: 1, max: 100 })
], validateRequest, async (req, res) => {
  try {
    const { 
      category, 
      priority, 
      targetAudience, 
      limit = 20, 
      page = 1, 
      search 
    } = req.query;
    
    // Build query
    let query = { 
      isActive: true,
      $or: [
        { expiresAt: { $exists: false } },
        { expiresAt: null },
        { expiresAt: { $gt: new Date() } }
      ]
    };
    
    if (category) {
      query.category = category;
    }
    
    if (priority) {
      query.priority = priority;
    }
    
    if (targetAudience) {
      query.targetAudience = targetAudience;
    }
    
    if (search) {
      query.$and = [
        query.$and || {},
        {
          $or: [
            { title: { $regex: search, $options: 'i' } },
            { content: { $regex: search, $options: 'i' } },
            { tags: { $in: [new RegExp(search, 'i')] } }
          ]
        }
      ];
    }
    
    // Calculate pagination
    const skip = (page - 1) * limit;
    
    // Get announcements
    const announcements = await Announcement.find(query)
      .populate('createdBy', 'name email')
      .sort({ isPinned: -1, publishedAt: -1 })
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
    console.error('Announcements fetch error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch announcements'
    });
  }
});

// @route   GET /api/announcements/:id
// @desc    Get single announcement
// @access  Public
router.get('/:id', [
  param('id').isMongoId()
], validateRequest, async (req, res) => {
  try {
    const announcement = await Announcement.findById(req.params.id)
      .populate('createdBy', 'name email');
    
    if (!announcement || !announcement.isActive) {
      return res.status(404).json({
        success: false,
        message: 'Announcement not found'
      });
    }
    
    // Check if announcement has expired
    if (announcement.isExpired()) {
      return res.status(404).json({
        success: false,
        message: 'Announcement has expired'
      });
    }
    
    // Increment views
    await announcement.incrementViews();
    
    res.json({
      success: true,
      data: announcement
    });
  } catch (error) {
    console.error('Announcement fetch error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch announcement'
    });
  }
});

// @route   POST /api/announcements
// @desc    Create new announcement
// @access  Private (Admin)
router.post('/', [
  authenticateToken,
  requirePermission('announcements', 'create'),
  body('title').trim().isLength({ min: 1, max: 200 }).withMessage('Title is required and must be less than 200 characters'),
  body('content').trim().isLength({ min: 1, max: 2000 }).withMessage('Content is required and must be less than 2000 characters'),
  body('priority').optional().isIn(['low', 'medium', 'high']),
  body('category').optional().isIn(['general', 'academic', 'sports', 'events', 'emergency', 'maintenance']),
  body('targetAudience').optional().isIn(['all', 'students', 'parents', 'staff', 'community']),
  body('isPinned').optional().isBoolean(),
  body('expiresAt').optional().isISO8601().withMessage('ExpiresAt must be a valid date'),
  body('tags').optional().isArray().withMessage('Tags must be an array'),
  body('attachments').optional().isArray().withMessage('Attachments must be an array')
], validateRequest, async (req, res) => {
  try {
    const {
      title,
      content,
      priority = 'medium',
      category = 'general',
      targetAudience = 'all',
      isPinned = false,
      expiresAt,
      tags = [],
      attachments = []
    } = req.body;
    
    const announcement = new Announcement({
      title,
      content,
      priority,
      category,
      targetAudience,
      isPinned,
      expiresAt: expiresAt ? new Date(expiresAt) : undefined,
      tags,
      attachments,
      createdBy: req.admin._id
    });
    
    await announcement.save();
    
    await announcement.populate('createdBy', 'name email');
    
    res.status(201).json({
      success: true,
      message: 'Announcement created successfully',
      data: announcement
    });
  } catch (error) {
    console.error('Announcement creation error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create announcement'
    });
  }
});

// @route   PUT /api/announcements/:id
// @desc    Update announcement
// @access  Private (Admin)
router.put('/:id', [
  authenticateToken,
  requirePermission('announcements', 'update'),
  param('id').isMongoId(),
  body('title').optional().trim().isLength({ min: 1, max: 200 }).withMessage('Title must be less than 200 characters'),
  body('content').optional().trim().isLength({ min: 1, max: 2000 }).withMessage('Content must be less than 2000 characters'),
  body('priority').optional().isIn(['low', 'medium', 'high']),
  body('category').optional().isIn(['general', 'academic', 'sports', 'events', 'emergency', 'maintenance']),
  body('targetAudience').optional().isIn(['all', 'students', 'parents', 'staff', 'community']),
  body('isPinned').optional().isBoolean(),
  body('isActive').optional().isBoolean(),
  body('expiresAt').optional().isISO8601().withMessage('ExpiresAt must be a valid date'),
  body('tags').optional().isArray().withMessage('Tags must be an array'),
  body('attachments').optional().isArray().withMessage('Attachments must be an array')
], validateRequest, async (req, res) => {
  try {
    const announcement = await Announcement.findById(req.params.id);
    
    if (!announcement) {
      return res.status(404).json({
        success: false,
        message: 'Announcement not found'
      });
    }
    
    const {
      title,
      content,
      priority,
      category,
      targetAudience,
      isPinned,
      isActive,
      expiresAt,
      tags,
      attachments
    } = req.body;
    
    // Update fields
    if (title !== undefined) announcement.title = title;
    if (content !== undefined) announcement.content = content;
    if (priority !== undefined) announcement.priority = priority;
    if (category !== undefined) announcement.category = category;
    if (targetAudience !== undefined) announcement.targetAudience = targetAudience;
    if (isPinned !== undefined) announcement.isPinned = isPinned;
    if (isActive !== undefined) announcement.isActive = isActive;
    if (expiresAt !== undefined) announcement.expiresAt = expiresAt ? new Date(expiresAt) : undefined;
    if (tags !== undefined) announcement.tags = tags;
    if (attachments !== undefined) announcement.attachments = attachments;
    
    await announcement.save();
    
    await announcement.populate('createdBy', 'name email');
    
    res.json({
      success: true,
      message: 'Announcement updated successfully',
      data: announcement
    });
  } catch (error) {
    console.error('Announcement update error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update announcement'
    });
  }
});

// @route   DELETE /api/announcements/:id
// @desc    Delete announcement
// @access  Private (Admin)
router.delete('/:id', [
  authenticateToken,
  requirePermission('announcements', 'delete'),
  param('id').isMongoId()
], validateRequest, async (req, res) => {
  try {
    const announcement = await Announcement.findById(req.params.id);
    
    if (!announcement) {
      return res.status(404).json({
        success: false,
        message: 'Announcement not found'
      });
    }
    
    await Announcement.findByIdAndDelete(req.params.id);
    
    res.json({
      success: true,
      message: 'Announcement deleted successfully'
    });
  } catch (error) {
    console.error('Announcement deletion error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete announcement'
    });
  }
});

// @route   POST /api/announcements/:id/pin
// @desc    Toggle pin status of announcement
// @access  Private (Admin)
router.post('/:id/pin', [
  authenticateToken,
  requirePermission('announcements', 'update'),
  param('id').isMongoId()
], validateRequest, async (req, res) => {
  try {
    const announcement = await Announcement.findById(req.params.id);
    
    if (!announcement) {
      return res.status(404).json({
        success: false,
        message: 'Announcement not found'
      });
    }
    
    await announcement.togglePin();
    
    res.json({
      success: true,
      message: `Announcement ${announcement.isPinned ? 'pinned' : 'unpinned'} successfully`,
      data: { isPinned: announcement.isPinned }
    });
  } catch (error) {
    console.error('Announcement pin toggle error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to toggle pin status'
    });
  }
});

// @route   GET /api/announcements/categories/list
// @desc    Get list of available categories
// @access  Public
router.get('/categories/list', (req, res) => {
  const categories = [
    { value: 'general', label: 'General' },
    { value: 'academic', label: 'Academic' },
    { value: 'sports', label: 'Sports' },
    { value: 'events', label: 'Events' },
    { value: 'emergency', label: 'Emergency' },
    { value: 'maintenance', label: 'Maintenance' }
  ];
  
  res.json({
    success: true,
    data: categories
  });
});

// @route   GET /api/announcements/priorities/list
// @desc    Get list of available priorities
// @access  Public
router.get('/priorities/list', (req, res) => {
  const priorities = [
    { value: 'low', label: 'Low', color: '#28a745' },
    { value: 'medium', label: 'Medium', color: '#ffc107' },
    { value: 'high', label: 'High', color: '#dc3545' }
  ];
  
  res.json({
    success: true,
    data: priorities
  });
});

// @route   GET /api/announcements/audiences/list
// @desc    Get list of available target audiences
// @access  Public
router.get('/audiences/list', (req, res) => {
  const audiences = [
    { value: 'all', label: 'Everyone' },
    { value: 'students', label: 'Students' },
    { value: 'parents', label: 'Parents' },
    { value: 'staff', label: 'Staff' },
    { value: 'community', label: 'Community' }
  ];
  
  res.json({
    success: true,
    data: audiences
  });
});

module.exports = router;