using AutoJJ.Application.Common.Interfaces;
using AutoJJ.Domain.Entities;
using FluentValidation;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace AutoJJ.Application.Projects.Queries.GetProjects;

// ── Get single project ────────────────────────────────────────────────────────
public record GetProjectQuery(Guid ProjectId, Guid UserId) : IRequest<ProjectDto?>;

// ── Get paginated list ────────────────────────────────────────────────────────
public record GetProjectsQuery(Guid UserId, int Page = 1, int PageSize = 20)
    : IRequest<ProjectsPageDto>;

// ── DTOs ──────────────────────────────────────────────────────────────────────
public record ProjectDto(
    Guid Id,
    string Title,
    string Status,
    string? ThumbnailUrl,
    double DurationSeconds,
    Guid? ActiveTemplateId,
    BeatAnalysisDto? BeatAnalysis,
    int MediaFilesCount,
    DateTime CreatedAt,
    DateTime UpdatedAt
);

public record BeatAnalysisDto(
    double Bpm,
    double[] Beats,
    double[] Chorus,
    double[] BassDrops,
    string Genre,
    double DurationSeconds
);

public record ProjectsPageDto(List<ProjectDto> Items, int Total, int Page, int PageSize);

// ── Handlers ──────────────────────────────────────────────────────────────────
public class GetProjectQueryHandler(IApplicationDbContext db, IStorageService storage)
    : IRequestHandler<GetProjectQuery, ProjectDto?>
{
    public async Task<ProjectDto?> Handle(GetProjectQuery request, CancellationToken ct)
    {
        var project = await db.Projects
            .Include(p => p.MediaFiles)
            .FirstOrDefaultAsync(p => p.Id == request.ProjectId && p.UserId == request.UserId, ct);

        return project is null ? null : await MapAsync(project, storage, ct);
    }
}

public class GetProjectsQueryHandler(IApplicationDbContext db, IStorageService storage)
    : IRequestHandler<GetProjectsQuery, ProjectsPageDto>
{
    public async Task<ProjectsPageDto> Handle(GetProjectsQuery request, CancellationToken ct)
    {
        var query = db.Projects
            .Include(p => p.MediaFiles)
            .Where(p => p.UserId == request.UserId)
            .OrderByDescending(p => p.UpdatedAt);

        var total = await query.CountAsync(ct);
        var items = await query
            .Skip((request.Page - 1) * request.PageSize)
            .Take(request.PageSize)
            .ToListAsync(ct);

        var dtos = new List<ProjectDto>();
        foreach (var p in items)
            dtos.Add(await MapAsync(p, storage, ct));

        return new ProjectsPageDto(dtos, total, request.Page, request.PageSize);
    }
}

// ── Mapping ───────────────────────────────────────────────────────────────────
file static class ProjectMapper
{
    public static async Task<ProjectDto> MapAsync(
        Project project,
        IStorageService storage,
        CancellationToken ct)
    {
        string? thumbnailUrl = null;
        if (project.ThumbnailKey is not null)
            thumbnailUrl = await storage.GenerateDownloadUrlAsync(project.ThumbnailKey, TimeSpan.FromHours(1), ct);

        BeatAnalysisDto? beatDto = null;
        if (project.BeatAnalysis is { } ba)
            beatDto = new BeatAnalysisDto(ba.Bpm, ba.Beats, ba.Chorus, ba.BassDrops, ba.Genre, ba.DurationSeconds);

        return new ProjectDto(
            project.Id,
            project.Title,
            project.Status.ToString(),
            thumbnailUrl,
            project.DurationSeconds,
            project.ActiveTemplateId,
            beatDto,
            project.MediaFiles.Count,
            project.CreatedAt,
            project.UpdatedAt
        );
    }
}
