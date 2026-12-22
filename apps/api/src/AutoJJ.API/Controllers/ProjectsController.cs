using AutoJJ.Application.Projects.Commands.CreateProject;
using AutoJJ.Application.Projects.Queries.GetProjects;
using AutoJJ.Application.RenderJobs.Commands.EnqueueRender;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;

namespace AutoJJ.API.Controllers;

[ApiController]
[Route("api/projects")]
[Authorize]
public class ProjectsController(IMediator mediator) : ControllerBase
{
    private Guid CurrentUserId =>
        Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? throw new UnauthorizedAccessException());

    [HttpGet]
    public async Task<IActionResult> GetProjects(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken ct = default)
    {
        var result = await mediator.Send(new GetProjectsQuery(CurrentUserId, page, pageSize), ct);
        return Ok(new { success = true, data = result });
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> GetProject(Guid id, CancellationToken ct = default)
    {
        var result = await mediator.Send(new GetProjectQuery(id, CurrentUserId), ct);
        return result is null ? NotFound() : Ok(new { success = true, data = result });
    }

    [HttpPost]
    public async Task<IActionResult> CreateProject(
        [FromBody] CreateProjectRequest request,
        CancellationToken ct = default)
    {
        var result = await mediator.Send(new CreateProjectCommand(CurrentUserId, request.Title), ct);
        return CreatedAtAction(nameof(GetProject), new { id = result.ProjectId },
            new { success = true, data = result });
    }

    [HttpPost("{id:guid}/render")]
    public async Task<IActionResult> EnqueueRender(
        Guid id,
        [FromBody] EnqueueRenderRequest request,
        CancellationToken ct = default)
    {
        var result = await mediator.Send(new EnqueueRenderCommand(
            id,
            CurrentUserId,
            new RenderConfigDto(
                request.Width,
                request.Height,
                request.Fps,
                request.Format,
                request.Quality,
                request.Platform)),
            ct);
        return Accepted(new { success = true, data = result });
    }
}

public record CreateProjectRequest(string Title);

public record EnqueueRenderRequest(
    int Width = 1080,
    int Height = 1920,
    int Fps = 30,
    string Format = "mp4",
    string Quality = "standard",
    string Platform = "tiktok"
);
