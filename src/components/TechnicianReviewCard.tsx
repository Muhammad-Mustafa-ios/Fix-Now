import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Star } from 'lucide-react';
import { ServiceReview } from '../types/fixnow';
import { UserAvatar } from './UserAvatar';

interface TechnicianReviewCardProps {
  requestId: string;
  technicianName: string;
  technicianPicture?: string;
  existingReview?: ServiceReview;
  canSubmit: boolean;
  onSubmitReview?: (payload: {
    rating: number;
    comment: string;
    tags: string[];
  }) => { error?: string } | Promise<{ error?: string }>;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Poor experience',
  2: 'Needs improvement',
  3: 'Satisfactory service',
  4: 'Very good service',
  5: 'Excellent workmanship',
};

const QUICK_FEEDBACK_TAGS = [
  'Punctual Arrival',
  'Clean & Safe Work',
  'Fair PKR Pricing',
  'Clear Communication',
  'Problem Resolved',
];

export const StarRatingDisplay: React.FC<{
  rating: number;
  size?: 'sm' | 'md';
}> = ({ rating, size = 'sm' }) => {
  const iconClass = size === 'md' ? 'w-4.5 h-4.5' : 'w-3.5 h-3.5';
  return (
    <span
      className="inline-flex items-center gap-0.5"
      aria-label={`${rating} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          className={`${iconClass} ${
            value <= Math.round(rating)
              ? 'text-amber-500 fill-amber-500'
              : 'text-slate-300'
          }`}
        />
      ))}
    </span>
  );
};

export const ReviewListItem: React.FC<{
  review: ServiceReview;
  showTechnician?: boolean;
}> = ({ review, showTechnician = false }) => (
  <article className="py-4 first:pt-1 last:pb-1 space-y-2">
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <UserAvatar
          name={review.customerName}
          imageUrl={review.customerProfilePicture}
          size="sm"
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900 truncate">
            {review.customerName}
          </p>
          <p className="text-xs text-slate-500 truncate">
            {review.problemName}
            {showTechnician ? ` · ${review.technicianName}` : ''}
            {' · '}
            <span className="tabular-nums">
              {new Date(review.createdAt).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </span>
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <StarRatingDisplay rating={review.rating} />
        <span className="text-xs font-semibold text-slate-800 tabular-nums">
          {review.rating.toFixed(1)}
        </span>
      </div>
    </div>

    <p className="text-sm text-slate-700 font-normal leading-relaxed">
      {review.comment}
    </p>

    {review.tags && review.tags.length > 0 && (
      <p className="text-xs text-emerald-700 font-medium">
        {review.tags.join(' · ')}
      </p>
    )}
  </article>
);

export const TechnicianReviewCard: React.FC<TechnicianReviewCardProps> = ({
  requestId,
  technicianName,
  technicianPicture,
  existingReview,
  canSubmit,
  onSubmitReview,
}) => {
  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submittedOk, setSubmittedOk] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitReview || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await onSubmitReview({
        rating,
        comment,
        tags: selectedTags,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      setSubmittedOk(true);
    } finally {
      setSubmitting(false);
    }
  };

  if (existingReview) {
    return (
      <section className="rounded-2xl fixnow-mint-glass p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <h3 className="font-display text-sm sm:text-base font-semibold text-[#0B1B36]">
              Customer Feedback Submitted
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <StarRatingDisplay rating={existingReview.rating} size="md" />
            <span className="text-sm font-semibold text-[#0B1B36] tabular-nums">
              {existingReview.rating}/5
            </span>
          </div>
        </div>

        <p className="text-sm text-slate-700 font-normal leading-relaxed">
          {existingReview.comment}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-1">
          <span>
            {existingReview.tags && existingReview.tags.length > 0
              ? existingReview.tags.join(' · ')
              : RATING_LABELS[existingReview.rating] || 'Verified feedback'}
          </span>
          <span className="tabular-nums">
            {new Date(existingReview.createdAt).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </span>
        </div>
      </section>
    );
  }

  if (!canSubmit) return null;

  const activeStars = hoverRating ?? rating;

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl fixnow-glass-card p-5 space-y-4"
    >
      <div className="flex items-center gap-3">
        <UserAvatar name={technicianName} imageUrl={technicianPicture} size="md" />
        <div className="min-w-0">
          <h3 className="font-display text-base font-semibold text-[#0B1B36]">
            Rate & Review {technicianName}
          </h3>
          <p className="text-xs sm:text-[13px] text-slate-500 font-normal">
            Share feedback on your completed repair ({requestId}) to help keep technician quality high.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {submittedOk && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>Thank you! Your review has been published to {technicianName}&apos;s profile.</span>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700">Select Rating</span>
          <span className="text-xs font-medium text-emerald-700">
            {RATING_LABELS[activeStars]} ({activeStars}/5)
          </span>
        </div>
        <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Technician rating">
          {[1, 2, 3, 4, 5].map((starValue) => {
            const filled = starValue <= activeStars;
            return (
              <button
                key={starValue}
                type="button"
                role="radio"
                aria-checked={rating === starValue}
                aria-label={`Rate ${starValue} star${starValue > 1 ? 's' : ''}`}
                onMouseEnter={() => setHoverRating(starValue)}
                onMouseLeave={() => setHoverRating(null)}
                onClick={() => setRating(starValue)}
                className={`w-11 h-11 rounded-xl border flex items-center justify-center transition-colors ${
                  filled
                    ? 'bg-amber-50 border-amber-300 text-amber-500'
                    : 'bg-slate-50 border-slate-200 text-slate-300 hover:border-slate-300'
                }`}
              >
                <Star className={`w-5 h-5 ${filled ? 'fill-amber-500' : ''}`} />
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <span className="block text-xs font-semibold text-slate-700">
          What stood out? (Optional)
        </span>
        <div className="flex flex-wrap gap-2">
          {QUICK_FEEDBACK_TAGS.map((tag) => {
            const active = selectedTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-colors min-h-[40px] inline-flex items-center justify-center text-center ${
                  active
                    ? 'bg-[#16803C] border-[#16803C] text-white'
                    : 'bg-white/75 border-white/70 text-[#143321] hover:bg-[#DCFCE7]'
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label
          htmlFor={`review-comment-${requestId}`}
          className="block text-xs font-semibold text-slate-700 mb-1.5"
        >
          Your Review Comment
        </label>
        <textarea
          id={`review-comment-${requestId}`}
          rows={3}
          required
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={`How was ${technicianName}'s repair quality, punctuality, and pricing?`}
          className="w-full p-3.5 rounded-xl fixnow-glass-input text-sm sm:text-[15px] font-normal leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-600"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-sm font-bold shadow-xs inline-flex items-center justify-center text-center transition-colors"
      >
        {submitting ? 'Submitting Review...' : 'Submit Rating & Review'}
      </button>
    </form>
  );
};
