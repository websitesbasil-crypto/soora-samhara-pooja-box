import mongoose from 'mongoose';

const RecoveryOutreachLogSchema = new mongoose.Schema({
  razorpayPaymentId: {
    type: String,
    required: true,
    unique: true,
    index: true,
    trim: true
  },
  razorpayOrderId: {
    type: String,
    default: '',
    trim: true
  },
  orderNumber: {
    type: String,
    default: '',
    trim: true,
    uppercase: true
  },
  phone: {
    type: String,
    default: '',
    trim: true
  },
  lastSentAt: {
    type: Date,
    default: null
  },
  lastChannel: {
    type: String,
    default: null
  },
  sendCount: {
    type: Number,
    default: 0
  },
  completedAt: {
    type: Date,
    default: null
  },
  recoveredOrderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order',
    default: null
  }
}, {
  timestamps: true
});

export default mongoose.model('RecoveryOutreachLog', RecoveryOutreachLogSchema);
