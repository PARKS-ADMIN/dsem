"use client";
import type { ComponentProps } from "react";
import { Button } from "@/components/ui";

/** 누르면 "정말 할까요?"를 묻고, 예일 때만 폼을 제출하는 버튼 */
export function ConfirmButton({ message, ...props }: ComponentProps<typeof Button> & { message: string }) {
  return (
    <Button
      type="submit"
      {...props}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    />
  );
}
