import { useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate, Link } from 'react-router-dom';
import { COLORS } from '../constants/design';
import { GlassCard, PremiumButton, AnimatedInput, GradientBackground } from '../components/GlassUI';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';
import { formatAuthError } from '../utils/authErrors';

export const Signup = () => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validateForm = () => {
    const newErrors: Record<string, string> = {};

    if (!formData.fullName.trim()) newErrors.fullName = 'Full name is required';
    if (!formData.email) newErrors.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email))
      newErrors.email = 'Invalid email format';
    if (!formData.password) newErrors.password = 'Password is required';
    else if (formData.password.length < 6)
      newErrors.password = 'Password must be at least 6 characters';
    if (!formData.confirmPassword) newErrors.confirmPassword = 'Please confirm your password';
    else if (formData.password !== formData.confirmPassword)
      newErrors.confirmPassword = 'Passwords do not match';

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setFormError(null);
    if (!validateForm()) return;

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: formData.email,
        password: formData.password,
        options: {
          data: {
            full_name: formData.fullName,
          },
        },
      });

      if (error) {
        console.error('[Signup] Error details:', {
          message: error.message,
          status: error.status,
          name: error.name,
        });
        const message = formatAuthError(error, 'Failed to create account');
        toast.error(message);
        setFormError(message);
        if (message !== "Can't reach the server, please try again") {
          setErrors({ email: message });
        }
      } else if (data.user) {
        toast.success('Account created! Check your email to verify.');
        setTimeout(() => navigate('/login'), 2000);
      } else {
        // Case: signup succeeded but no user returned (email confirmation required)
        toast.success('Account created! Check your email to verify.');
        setTimeout(() => navigate('/login'), 2000);
      }
    } catch (err: unknown) {
      console.error('[Signup] Unexpected error:', err);
      const message = formatAuthError(err, 'Failed to create account');
      toast.error(message);
      setFormError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1,
        delayChildren: 0.1,
      },
    },
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 20 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: 0.5, ease: 'easeOut' as const },
    },
  };

  return (
    <GradientBackground className="bg-gradient-to-br from-[#000000] via-[#000000] to-[#000000]">
      <div className="min-h-screen flex items-center justify-center px-4 py-12">
        <motion.div
          className="w-full max-w-md"
          variants={containerVariants}
          initial="hidden"
          animate="visible"
        >
          {/* Header */}
          <motion.div className="text-center mb-8" variants={itemVariants}>
            <motion.h1
              className="text-5xl font-black mb-2 tracking-tight"
              style={{ color: COLORS.text, fontFamily: 'Outfit, sans-serif' }}
            >
              Musick
            </motion.h1>
            <p style={{ color: COLORS.textSecondary }}>Create your account</p>
          </motion.div>

          {/* Signup Card */}
          <motion.div variants={itemVariants}>
            <GlassCard variant="lg" className="p-8 border border-white/10 glass-card-surface" interactive={false}>
              <form onSubmit={handleSignup} className="space-y-4">
                {formError && (
                  <div
                    role="alert"
                    className="rounded-xl px-4 py-3 text-sm font-medium bg-red-500/10 border border-red-500/30 text-red-300"
                  >
                    {formError}
                  </div>
                )}
                {/* Full Name */}
                <motion.div variants={itemVariants}>
                  <label
                    htmlFor="signup-fullname"
                    className="block text-sm font-medium mb-2"
                    style={{ color: COLORS.textSecondary }}
                  >
                    Full Name
                  </label>
                  <AnimatedInput
                    id="signup-fullname"
                    type="text"
                    placeholder="John Doe"
                    name="fullName"
                    autoComplete="name"
                    value={formData.fullName}
                    onChange={handleChange}
                    error={errors.fullName}
                    disabled={loading}
                  />
                </motion.div>

                {/* Email */}
                <motion.div variants={itemVariants}>
                  <label
                    htmlFor="signup-email"
                    className="block text-sm font-medium mb-2"
                    style={{ color: COLORS.textSecondary }}
                  >
                    Email
                  </label>
                  <AnimatedInput
                    id="signup-email"
                    type="email"
                    placeholder="you@example.com"
                    name="email"
                    autoComplete="email"
                    value={formData.email}
                    onChange={handleChange}
                    error={errors.email}
                    disabled={loading}
                  />
                </motion.div>

                {/* Password */}
                <motion.div variants={itemVariants}>
                  <label
                    htmlFor="signup-password"
                    className="block text-sm font-medium mb-2"
                    style={{ color: COLORS.textSecondary }}
                  >
                    Password
                  </label>
                  <AnimatedInput
                    id="signup-password"
                    type="password"
                    placeholder="••••••••"
                    name="password"
                    autoComplete="new-password"
                    value={formData.password}
                    onChange={handleChange}
                    error={errors.password}
                    disabled={loading}
                  />
                </motion.div>

                {/* Confirm Password */}
                <motion.div variants={itemVariants}>
                  <label
                    htmlFor="signup-confirm-password"
                    className="block text-sm font-medium mb-2"
                    style={{ color: COLORS.textSecondary }}
                  >
                    Confirm Password
                  </label>
                  <AnimatedInput
                    id="signup-confirm-password"
                    type="password"
                    placeholder="••••••••"
                    name="confirmPassword"
                    autoComplete="new-password"
                    value={formData.confirmPassword}
                    onChange={handleChange}
                    error={errors.confirmPassword}
                    disabled={loading}
                  />
                </motion.div>

                {/* Create Account Button */}
                <motion.div variants={itemVariants} className="pt-2">
                  <PremiumButton
                    type="submit"
                    size="lg"
                    className="w-full bg-[#7CFF5B] text-black hover:scale-[1.02] active:scale-[0.98] transition-transform"
                    disabled={loading}
                    loading={loading}
                  >
                    Create Account
                  </PremiumButton>
                </motion.div>
              </form>
            </GlassCard>
          </motion.div>

          {/* Sign In Link */}
          <motion.p
            className="text-center mt-6"
            style={{ color: COLORS.textSecondary }}
            variants={itemVariants}
          >
            Already have an account?{' '}
            <Link
              to="/login"
              style={{ color: COLORS.accent }}
              className="font-semibold hover:opacity-80 transition-opacity"
            >
              Sign in
            </Link>
          </motion.p>
        </motion.div>
      </div>
    </GradientBackground>
  );
};
