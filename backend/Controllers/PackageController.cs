using backend.Data;
using backend.Dtos;
using backend.Mappers;
using FuzzySharp;
using FuzzySharp.PreProcess;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Conventions;

namespace backend.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class PackageController : ControllerBase
    {
        private readonly AppDbContext ctx;

        private int numberOfPackagesPerPage = 10;

        public record PagedResult<T>(List<T> Packages, int TotalPages);

        public PackageController(AppDbContext ctx)
        {
            this.ctx = ctx;
        }

        [HttpGet]
        public async Task<ActionResult<PagedResult<PackageDTO>>> GetPackagesByPage([FromQuery] int pageNumber = 1)
        {

            if (pageNumber <= 0)
            {
                return BadRequest("Invalid page number.");
            }

            var totalPackages = await ctx.Packages.CountAsync();
            var totalPages = Math.Max(1, (int)Math.Ceiling((double)totalPackages / numberOfPackagesPerPage));

            if (pageNumber > totalPages)
            {
                return BadRequest("Page number out of bounds.");
            }

            var packages = await ctx.Packages.OrderBy(p => p.Title)
                                             .Skip((pageNumber - 1) * numberOfPackagesPerPage)
                                             .Take(numberOfPackagesPerPage)
                                             .Select(p => p.ToPackageDTO())
                                             .ToListAsync();

            return Ok(new PagedResult<PackageDTO>(packages, totalPages));
        }

        [HttpGet("{id}")]
        public async Task<IActionResult> GetPackageById(string id)
        {
            var package = await ctx.Packages.Where(p => p.Packageid == id).Select(p => p.ToPackageDTO()).FirstOrDefaultAsync();

            if (package == null)
            {
                return NotFound();
            }

            return Ok(package);
        }

        [HttpGet("search")]
        public async Task<ActionResult<PagedResult<PackageDTO>>> SearchPackages([FromQuery] string searchTerm, [FromQuery] string? searchTarget, [FromQuery] int pageNumber = 1)
        {
            if (pageNumber <= 0 || string.IsNullOrWhiteSpace(searchTerm))
            {
                return BadRequest("Invalid page number or search term.");
            }

            var query = await ctx.Packages.AsNoTracking().ToListAsync();

            var relevantPackages = query.Select(p => 
                                                {
                                                    var titleScore = Fuzz.PartialRatio(p.Title, searchTerm, PreprocessMode.Full);
                                                    var publisherScore = Fuzz.PartialRatio(p.Publisher ?? "", searchTerm, PreprocessMode.Full);

                                                    var score = searchTarget switch
                                                    {
                                                        "title" => titleScore,
                                                        "publisher" => publisherScore,
                                                        _ => Math.Max(titleScore, publisherScore)
                                                    };

                                                    return new { Package = p, Score = score };
                                                })
                                        .Where(x => x.Score >= 70)
                                        .OrderByDescending(x => x.Score)
                                        .Select(x => x.Package)
                                        .ToList();

            var totalPackages = relevantPackages.Count();
            var totalPages = Math.Max(1, (int)Math.Ceiling((double)totalPackages / numberOfPackagesPerPage));

            if (pageNumber > totalPages)
            {
                return BadRequest("Page number out of bounds.");
            }

            var packages = relevantPackages.Skip((pageNumber - 1) * numberOfPackagesPerPage)
                                           .Take(numberOfPackagesPerPage)
                                           .Select(p => p.ToPackageDTO())
                                           .ToList();

            return Ok(new PagedResult<PackageDTO>(packages, totalPages));
        }
    }
}
