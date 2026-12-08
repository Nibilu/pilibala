function syntheticOptionId(existing, preferred) {
    const ids = new Set(existing);
    let candidate = preferred;
    for (let suffix = 2; ids.has(candidate); suffix += 1)
        candidate = `${preferred}_${suffix}`;
    return candidate;
}
/** Project a complete canonical form into the legacy storage/answer contract. */
export function questionSetToAskUserQuestionsPayload(questionSet) {
    return {
        version: 1,
        ...(questionSet.title ? { title: questionSet.title.slice(0, 240) } : {}),
        ...(questionSet.submitLabel ? { submitLabel: questionSet.submitLabel.slice(0, 120) } : {}),
        questionSet,
        questions: questionSet.questions.map((question) => {
            const options = (question.options ?? []).map(({ id, label, description }) => ({
                id, label, ...(description !== undefined ? { description } : {}),
            }));
            const freeTextOption = question.answerMode === "text"
                ? {
                    id: "pilibala_text_answer",
                    label: question.header || "Type an answer",
                    ...(question.textValidation?.inputType
                        ? { description: `Expected ${question.textValidation.inputType} input` } : {}),
                    freeText: true,
                }
                : question.customAnswer?.enabled
                    ? {
                        id: syntheticOptionId(options.map((option) => option.id), "pilibala_custom_answer"),
                        label: question.customAnswer.label || "Other",
                        ...(question.customAnswer.placeholder !== undefined
                            ? { description: question.customAnswer.placeholder } : {}),
                        freeText: true,
                    }
                    : null;
            return {
                id: question.id,
                prompt: question.prompt,
                ...((question.helpText || question.header) ? { helpText: question.helpText ?? question.header } : {}),
                selectionMode: question.answerMode === "multi_select" ? "multi" : "single",
                required: question.required,
                allowOther: freeTextOption !== null,
                options: freeTextOption ? [...options, freeTextOption] : options,
            };
        }),
    };
}
export function onboardingWelcomeQuestionPayload() {
    return questionSetToAskUserQuestionsPayload({
        schema: "pilibala.question_set.v1",
        submitLabel: "Continue",
        questions: [{
                id: "what_next",
                prompt: "What would you like to do first?",
                answerMode: "single_select",
                required: true,
                options: [
                    { id: "interview", label: "Interview me about my goals" },
                    { id: "show_capabilities", label: "Tell me what Pilibala can do" },
                    { id: "do_task", label: "Help me accomplish a task" },
                ],
            }, {
                id: "task_description",
                prompt: "Describe the task you want help with",
                answerMode: "text",
                required: false,
            }],
    });
}
//# sourceMappingURL=question-set.js.map