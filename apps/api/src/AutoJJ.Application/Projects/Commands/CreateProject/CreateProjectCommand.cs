using AutoJJ.Application.Common.Interfaces;
using AutoJJ.Domain.Entities;
using FluentValidation;
using MediatR;

namespace AutoJJ.Application.Projects.Commands.CreateProject;

public record CreateProjectCommand(Guid UserId, string Title) : IRequest<CreateProjectResult>;

public record CreateProjectResult(Guid ProjectId, string Title);

public class CreateProjectCommandValidator : AbstractValidator<CreateProjectCommand>
{
    public CreateProjectCommandValidator()
    {
        RuleFor(x => x.UserId).NotEmpty();
        RuleFor(x => x.Title)
            .NotEmpty()
            .MaximumLength(120)
            .WithMessage("Title must be between 1 and 120 characters.");
    }
}

public class CreateProjectCommandHandler(IApplicationDbContext db)
    : IRequestHandler<CreateProjectCommand, CreateProjectResult>
{
    public async Task<CreateProjectResult> Handle(
        CreateProjectCommand request,
        CancellationToken cancellationToken)
    {
        var project = Project.Create(request.UserId, request.Title);
        db.Projects.Add(project);
        await db.SaveChangesAsync(cancellationToken);
        return new CreateProjectResult(project.Id, project.Title);
    }
}
