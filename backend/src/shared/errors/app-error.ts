export class ApiError extends Error {
    public readonly code: string;
    public readonly statusCode: number;
    public readonly details?: unknown;

    constructor(
        message: string,
        statusCode: number = 500,
        code: string,
        details?: unknown
    ){
        super(message);

        Object.setPrototypeOf(this, new.target.prototype);
        this.name = this.constructor.name;
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;

        if(Error.captureStackTrace){
            Error.captureStackTrace(this, this.constructor);
        }
    }
}   