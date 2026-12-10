import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../shared/errors/app-error.js';

export const notFoundMiddleware = (req: Request, res: Response , next: NextFunction) => {
    const error = new ApiError (
        `Route ${req.method} ${req.originalUrl} not found`,
        404,
        'ROUTE_NOT_FOUND',

    {
        method: req.method,
        path: req.path
    }
    )
    next(error)
}