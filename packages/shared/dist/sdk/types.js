export class PilibalaError extends Error {
    status;
    code;
    next;
    details;
    constructor(init) {
        super(init.message);
        this.name = "PilibalaError";
        this.status = init.status;
        this.code = init.code;
        if (init.next !== undefined) {
            this.next = init.next;
        }
        if (init.details !== undefined) {
            this.details = init.details;
        }
    }
}
//# sourceMappingURL=types.js.map