const mongoose = require('mongoose');

const announcementSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, 'Title is required'],
    trim: true,
    maxlength: [200, 'Title cannot exceed 200 characters']
  },
  content: {
    type: String,
    required: [true, 'Content is required'],
    trim: true,
    maxlength: [2000, 'Content cannot exceed 2000 characters']
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high'],
    default: 'medium'
  },
  category: {
    type: String,
    enum: ['general', 'academic', 'sports', 'events', 'emergency', 'maintenance'],
    default: 'general'
  },
  targetAudience: {
    type: String,
    enum: ['all', 'students', 'parents', 'staff', 'community'],
    default: 'all'
  },
  isActive: {
    type: Boolean,
    default: true
  },
  isPinned: {
    type: Boolean,
    default: false
  },
  publishedAt: {
    type: Date,
    default: Date.now
  },
  expiresAt: {
    type: Date,
    validate: {
      validator: function(v) {
        return !v || v > new Date();
      },
      message: 'Expiration date must be in the future'
    }
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    required: true
  },
  attachments: [{
    name: String,
    url: String,
    type: String,
    size: Number
  }],
  views: {
    type: Number,
    default: 0
  },
  tags: [{
    type: String,
    trim: true,
    lowercase: true
  }]
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Index for better query performance
announcementSchema.index({ isActive: 1, isPinned: 1, publishedAt: -1 });
announcementSchema.index({ category: 1, isActive: 1 });
announcementSchema.index({ targetAudience: 1, isActive: 1 });
announcementSchema.index({ priority: 1, isActive: 1 });
announcementSchema.index({ expiresAt: 1 });

// Virtual for formatted date
announcementSchema.virtual('formattedDate').get(function() {
  return this.publishedAt.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
});

// Virtual for time since published
announcementSchema.virtual('timeAgo').get(function() {
  const now = new Date();
  const diffInSeconds = Math.floor((now - this.publishedAt) / 1000);
  
  if (diffInSeconds < 60) return 'Just now';
  if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)} minutes ago`;
  if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)} hours ago`;
  if (diffInSeconds < 2592000) return `${Math.floor(diffInSeconds / 86400)} days ago`;
  
  return this.formattedDate;
});

// Pre-save middleware to ensure tags are unique
announcementSchema.pre('save', function(next) {
  if (this.tags && this.tags.length > 0) {
    this.tags = [...new Set(this.tags)];
  }
  next();
});

// Static method to get active announcements
announcementSchema.statics.getActive = function() {
  return this.find({ 
    isActive: true,
    $or: [
      { expiresAt: { $exists: false } },
      { expiresAt: null },
      { expiresAt: { $gt: new Date() } }
    ]
  }).sort({ isPinned: -1, publishedAt: -1 });
};

// Static method to get by category
announcementSchema.statics.getByCategory = function(category) {
  return this.find({ 
    category, 
    isActive: true,
    $or: [
      { expiresAt: { $exists: false } },
      { expiresAt: null },
      { expiresAt: { $gt: new Date() } }
    ]
  }).sort({ isPinned: -1, publishedAt: -1 });
};

// Static method to get by priority
announcementSchema.statics.getByPriority = function(priority) {
  return this.find({ 
    priority, 
    isActive: true,
    $or: [
      { expiresAt: { $exists: false } },
      { expiresAt: null },
      { expiresAt: { $gt: new Date() } }
    ]
  }).sort({ publishedAt: -1 });
};

// Instance method to increment views
announcementSchema.methods.incrementViews = function() {
  this.views += 1;
  return this.save();
};

// Instance method to pin/unpin
announcementSchema.methods.togglePin = function() {
  this.isPinned = !this.isPinned;
  return this.save();
};

// Instance method to check if expired
announcementSchema.methods.isExpired = function() {
  return this.expiresAt && this.expiresAt < new Date();
};

module.exports = mongoose.model('Announcement', announcementSchema);