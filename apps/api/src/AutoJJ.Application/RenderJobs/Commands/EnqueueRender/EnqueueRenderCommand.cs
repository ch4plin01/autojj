using AutoJJ.Application.Common.Interfaces;
using AutoJJ.Domain.Entities;
using FluentValidation;
using MediatR;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;

namespace AutoJJ.Application.RenderJobs.Commands.EnqueueRender;

public record EnqueueRenderCommand(
    Guid ProjectId,
    Guid UserId,
    RenderConfigDto Config
) : IRequest<EnqueueRenderResult>;

public record RenderConfigDto(
    int Width,
    int Height,
    int Fps,
    string Format,
    string Quality,
    string Platform
);

public record EnqueueRenderResult(Guid RenderJobId, string QueueJobId);

public class EnqueueRenderCommandValidator : AbstractValidator<EnqueueRenderCommand>
{
    private static readonly string[] ValidFormats = ["mp4", "webm"];
    private static readonly string[] ValidQualities = ["draft", "standard", "high"];
    private static readonly string[] ValidPlatforms = ["tiktok", "reels", "shorts", "custom"];

    public EnqueueRenderCommandValidator()
    {
        RuleFor(x => x.ProjectId).NotEmpty();
        RuleFor(x => x.UserId).NotEmpty();
        RuleFor(x => x.Config.Width).InclusiveBetween(360, 4096);
        RuleFor(x => x.Config.Height).InclusiveBetween(360, 4096);
        RuleFor(x => x.Config.Fps).InclusiveBetween(15, 120);
        RuleFor(x => x.Config.Format).Must(f => ValidFormats.Contains(f));
        RuleFor(x => x.Config.Quality).Must(q => ValidQualities.Contains(q));
        RuleFor(x => x.Config.Platform).Must(p => ValidPlatforms.Contains(p));
    }
}

public class EnqueueRenderCommandHandler(
    IApplicationDbContext db,
    IRenderQueue queue)
    : IRequestHandler<EnqueueRenderCommand, EnqueueRenderResult>
{
    public async Task<EnqueueRenderResult> Handle(
        EnqueueRenderCommand request,
        CancellationToken ct)
    {
        var project = await db.Projects
            .FirstOrDefaultAsync(p => p.Id == request.ProjectId && p.UserId == request.UserId, ct)
            ?? throw new InvalidOperationException("Project not found.");

        if (project.Status == ProjectStatus.Rendering)
            throw new InvalidOperationException("A render is already in progress.");

        var configJson = JsonSerializer.Serialize(request.Config);
        var renderJob = RenderJob.Create(request.ProjectId, configJson);
        db.RenderJobs.Add(renderJob);
        project.StartRendering();
        await db.SaveChangesAsync(ct);

        var queueJobId = await queue.EnqueueRenderAsync(renderJob.Id, ct);
        return new EnqueueRenderResult(renderJob.Id, queueJobId);
    }
}
