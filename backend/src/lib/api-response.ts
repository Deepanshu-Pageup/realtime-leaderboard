export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

export interface ApiErrorResponse {
  success:boolean;
  error: {
    code: number;
    message: string;
  }
}

export interface ValidationErrorResponse {
  success: boolean;
  error: {
    code: number;
    message: string;
    validationErrors: Record<string, string[]>;
  }
}