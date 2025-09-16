const express = require('express');
const router = express.Router();
const Gallery = require('../models/Gallery');
const { authenticateToken, requirePermission, optionalAuth } = require('../middleware/auth');
const { uploadSingle, uploadMultiple, deleteFile } = require('../middleware/upload');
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

// @route   GET /api/gallery
// @desc    Get all active gallery items
// @access  Public
router.get('/', [
  query('category').optional().isIn(['academic', 'sports', 'events', 'facilities', 'students', 'staff', 'other']),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('page').optional().isInt({ min: 1 }),
  query('search').optional().isLength({ min: 1, max: 100 })
], validateRequest, async (req, res) => {
  try {
    const { category, limit = 20, page = 1, search } = req.query;
    
    // Build query
    let query = { isActive: true };
    
    if (category) {
      query.category = category;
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
    console.error('Gallery fetch error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch gallery items'
    });
  }
});

// @route   GET /api/gallery/:id
// @desc    Get single gallery item
// @access  Public
router.get('/:id', [
  param('id').isMongoId()
], validateRequest, async (req, res) => {
  try {
    const galleryItem = await Gallery.findById(req.params.id)
      .populate('uploadedBy', 'name email');
    
    if (!galleryItem || !galleryItem.isActive) {
      return res.status(404).json({
        success: false,
        message: 'Gallery item not found'
      });
    }
    
    // Increment views
    await galleryItem.incrementViews();
    
    res.json({
      success: true,
      data: galleryItem
    });
  } catch (error) {
    console.error('Gallery item fetch error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch gallery item'
    });
  }
});

// @route   POST /api/gallery
// @desc    Create new gallery item
// @access  Private (Admin)
router.post('/', [
  authenticateToken,
  requirePermission('gallery', 'create'),
  uploadSingle('image'),
  body('title').trim().isLength({ min: 1, max: 100 }).withMessage('Title is required and must be less than 100 characters'),
  body('description').optional().trim().isLength({ max: 500 }).withMessage('Description must be less than 500 characters'),
  body('category').optional().isIn(['academic', 'sports', 'events', 'facilities', 'students', 'staff', 'other']),
  body('tags').optional().isArray().withMessage('Tags must be an array')
], validateRequest, async (req, res) => {
  try {
    if (!req.fileInfo) {
      return res.status(400).json({
        success: false,
        message: 'Image is required'
      });
    }
    
    const { title, description, category = 'other', tags = [] } = req.body;
    
    const galleryItem = new Gallery({
      title,
      description,
      category,
      tags,
      imageUrl: req.fileInfo.url,
      cloudinaryId: req.fileInfo.publicId,
      uploadedBy: req.admin._id
    });
    
    await galleryItem.save();
    
    await galleryItem.populate('uploadedBy', 'name email');
    
    res.status(201).json({
      success: true,
      message: 'Gallery item created successfully',
      data: galleryItem
    });
  } catch (error) {
    console.error('Gallery creation error:', error);
    
    // Clean up uploaded file if database save fails
    if (req.fileInfo) {
      try {
        await deleteFile(req.fileInfo.publicId);
      } catch (deleteError) {
        console.error('Error cleaning up file:', deleteError);
      }
    }
    
    res.status(500).json({
      success: false,
      message: 'Failed to create gallery item'
    });
  }
});

// @route   POST /api/gallery/bulk
// @desc    Create multiple gallery items
// @access  Private (Admin)
router.post('/bulk', [
  authenticateToken,
  requirePermission('gallery', 'create'),
  uploadMultiple('images', 10),
  body('items').isArray({ min: 1, max: 10 }).withMessage('Items must be an array with 1-10 items'),
  body('items.*.title').trim().isLength({ min: 1, max: 100 }).withMessage('Title is required for each item'),
  body('items.*.description').optional().trim().isLength({ max: 500 }).withMessage('Description must be less than 500 characters'),
  body('items.*.category').optional().isIn(['academic', 'sports', 'events', 'facilities', 'students', 'staff', 'other'])
], validateRequest, async (req, res) => {
  try {
    if (!req.filesInfo || req.filesInfo.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Images are required'
      });
    }
    
    const { items } = req.body;
    
    if (items.length !== req.filesInfo.length) {
      return res.status(400).json({
        success: false,
        message: 'Number of items must match number of uploaded images'
      });
    }
    
    const galleryItems = items.map((item, index) => ({
      title: item.title,
      description: item.description || '',
      category: item.category || 'other',
      tags: item.tags || [],
      imageUrl: req.filesInfo[index].url,
      cloudinaryId: req.filesInfo[index].publicId,
      uploadedBy: req.admin._id
    }));
    
    const createdItems = await Gallery.insertMany(galleryItems);
    
    res.status(201).json({
      success: true,
      message: `${createdItems.length} gallery items created successfully`,
      data: createdItems
    });
  } catch (error) {
    console.error('Bulk gallery creation error:', error);
    
    // Clean up uploaded files if database save fails
    if (req.filesInfo) {
      try {
        const publicIds = req.filesInfo.map(file => file.publicId);
        await deleteFiles(publicIds);
      } catch (deleteError) {
        console.error('Error cleaning up files:', deleteError);
      }
    }
    
    res.status(500).json({
      success: false,
      message: 'Failed to create gallery items'
    });
  }
});

// @route   PUT /api/gallery/:id
// @desc    Update gallery item
// @access  Private (Admin)
router.put('/:id', [
  authenticateToken,
  requirePermission('gallery', 'update'),
  param('id').isMongoId(),
  body('title').optional().trim().isLength({ min: 1, max: 100 }).withMessage('Title must be less than 100 characters'),
  body('description').optional().trim().isLength({ max: 500 }).withMessage('Description must be less than 500 characters'),
  body('category').optional().isIn(['academic', 'sports', 'events', 'facilities', 'students', 'staff', 'other']),
  body('tags').optional().isArray().withMessage('Tags must be an array'),
  body('isActive').optional().isBoolean().withMessage('isActive must be a boolean')
], validateRequest, async (req, res) => {
  try {
    const galleryItem = await Gallery.findById(req.params.id);
    
    if (!galleryItem) {
      return res.status(404).json({
        success: false,
        message: 'Gallery item not found'
      });
    }
    
    const { title, description, category, tags, isActive } = req.body;
    
    // Update fields
    if (title !== undefined) galleryItem.title = title;
    if (description !== undefined) galleryItem.description = description;
    if (category !== undefined) galleryItem.category = category;
    if (tags !== undefined) galleryItem.tags = tags;
    if (isActive !== undefined) galleryItem.isActive = isActive;
    
    await galleryItem.save();
    
    await galleryItem.populate('uploadedBy', 'name email');
    
    res.json({
      success: true,
      message: 'Gallery item updated successfully',
      data: galleryItem
    });
  } catch (error) {
    console.error('Gallery update error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update gallery item'
    });
  }
});

// @route   DELETE /api/gallery/:id
// @desc    Delete gallery item
// @access  Private (Admin)
router.delete('/:id', [
  authenticateToken,
  requirePermission('gallery', 'delete'),
  param('id').isMongoId()
], validateRequest, async (req, res) => {
  try {
    const galleryItem = await Gallery.findById(req.params.id);
    
    if (!galleryItem) {
      return res.status(404).json({
        success: false,
        message: 'Gallery item not found'
      });
    }
    
    // Delete from Cloudinary
    try {
      await deleteFile(galleryItem.cloudinaryId);
    } catch (deleteError) {
      console.error('Error deleting file from Cloudinary:', deleteError);
    }
    
    // Delete from database
    await Gallery.findByIdAndDelete(req.params.id);
    
    res.json({
      success: true,
      message: 'Gallery item deleted successfully'
    });
  } catch (error) {
    console.error('Gallery deletion error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete gallery item'
    });
  }
});

// @route   POST /api/gallery/:id/like
// @desc    Like a gallery item
// @access  Public
router.post('/:id/like', [
  param('id').isMongoId()
], validateRequest, async (req, res) => {
  try {
    const galleryItem = await Gallery.findById(req.params.id);
    
    if (!galleryItem || !galleryItem.isActive) {
      return res.status(404).json({
        success: false,
        message: 'Gallery item not found'
      });
    }
    
    await galleryItem.toggleLike();
    
    res.json({
      success: true,
      message: 'Gallery item liked',
      data: { likes: galleryItem.likes }
    });
  } catch (error) {
    console.error('Gallery like error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to like gallery item'
    });
  }
});

// @route   GET /api/gallery/categories/list
// @desc    Get list of available categories
// @access  Public
router.get('/categories/list', (req, res) => {
  const categories = [
    { value: 'academic', label: 'Academic' },
    { value: 'sports', label: 'Sports' },
    { value: 'events', label: 'Events' },
    { value: 'facilities', label: 'Facilities' },
    { value: 'students', label: 'Students' },
    { value: 'staff', label: 'Staff' },
    { value: 'other', label: 'Other' }
  ];
  
  res.json({
    success: true,
    data: categories
  });
});

module.exports = router;