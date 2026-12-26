"use client";
import { cn } from "@/lib/utils";
import React from "react";
import { motion, useAnimate } from "motion/react";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  className?: string;
  children: React.ReactNode;
}

export const Button = ({ className, children, disabled, ...props }: ButtonProps) => {
  const [scope, animate] = useAnimate();

  const animateIfMounted = async (
    selector: string,
    keyframes: Parameters<typeof animate>[1],
    options?: Parameters<typeof animate>[2],
  ) => {
    if (!scope.current) return;
    try {
      await animate(selector, keyframes, options);
    } catch {
      // Ignore animations when the button unmounts mid-flight
    }
  };

  const animateLoading = async () => {
    await animateIfMounted(
      ".loader",
      {
        width: "20px",
        scale: 1,
        display: "block",
      },
      {
        duration: 0.2,
      },
    );
  };

  const animateSuccess = async () => {
    await animateIfMounted(
      ".loader",
      {
        width: "0px",
        scale: 0,
        display: "none",
      },
      {
        duration: 0.2,
      },
    );
    await animateIfMounted(
      ".check",
      {
        width: "20px",
        scale: 1,
        display: "block",
      },
      {
        duration: 0.2,
      },
    );

    await animateIfMounted(
      ".check",
      {
        width: "0px",
        scale: 0,
        display: "none",
      },
      {
        delay: 2,
        duration: 0.2,
      },
    );
  };

  const handleClick = async (event: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    try {
      await animateLoading();
      await props.onClick?.(event);
      await animateSuccess();
    } catch {
      await animateIfMounted(
        ".loader",
        {
          width: "0px",
          scale: 0,
          display: "none",
        },
        {
          duration: 0.2,
        },
      );
    }
  };

  const {
    onClick: _onClick,
    onDrag: _onDrag,
    onDragStart: _onDragStart,
    onDragEnd: _onDragEnd,
    onAnimationStart: _onAnimationStart,
    onAnimationEnd: _onAnimationEnd,
    ...buttonProps
  } = props;

  return (
    <motion.button
      ref={scope}
      disabled={disabled}
      className={cn(
        "flex min-w-[120px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 font-semibold text-zinc-950 ring-offset-2 transition duration-200 hover:bg-emerald-400 hover:ring-2 hover:ring-emerald-400/50 dark:ring-offset-black disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:ring-0 disabled:hover:bg-emerald-500 shadow-sm shadow-emerald-500/20 active:scale-[0.98]",
        className,
      )}
      {...buttonProps}
      onClick={handleClick}
    >
      <div className="flex items-center gap-2">
        <Loader />
        <CheckIcon />
        <span>{children}</span>
      </div>
    </motion.button>
  );
};

const Loader = () => {
  return (
    <motion.svg
      animate={{
        rotate: [0, 360],
      }}
      initial={{
        scale: 0,
        width: 0,
        display: "none",
      }}
      style={{
        scale: 0.5,
        display: "none",
      }}
      transition={{
        duration: 0.3,
        repeat: Infinity,
        ease: "linear",
      }}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="loader text-current shrink-0"
    >
      <path stroke="none" d="M0 0h24v24H0z" fill="none" />
      <path d="M12 3a9 9 0 1 0 9 9" />
    </motion.svg>
  );
};

const CheckIcon = () => {
  return (
    <motion.svg
      initial={{
        scale: 0,
        width: 0,
        display: "none",
      }}
      style={{
        scale: 0.5,
        display: "none",
      }}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="check text-current shrink-0"
    >
      <path stroke="none" d="M0 0h24v24H0z" fill="none" />
      <path d="M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0" />
      <path d="M9 12l2 2l4 -4" />
    </motion.svg>
  );
};
export default Button;
